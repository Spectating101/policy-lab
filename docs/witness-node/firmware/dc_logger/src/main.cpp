// Witness DC logger firmware for docs/witness-node/netlists/dc_measurement_logger.json.
//
// Every DS3231 1 Hz tick: read the INA219 and integrate energy. Every interval:
// append one record to /witness.csv on the SD card. Each record carries the SHA-256
// of the previous line and an ECDSA P-256 signature over its own fields, so a
// verifier can detect edited, dropped or reordered records (tools/verify_log.py).
// The RTC is set from GNSS time (NMEA, whole seconds) and each record states how
// stale that discipline is and the last measured RTC-minus-GNSS offset.
//
// Limits stated in ../README.md: the signing key lives in ESP32 flash (NVS), not in
// a secure element, so anyone with physical access and no flash encryption can read
// it; NMEA time resolves seconds, not the sub-second offset a PPS input would give.
//
// Pins follow the netlist: I2C SDA 21 / SCL 22 (DS3231 0x68, INA219 0x40),
// GNSS UART2 RX 16 / TX 17, SD on SPI SCK 18 / MISO 4 / MOSI 23 / CS 5,
// DS3231 SQW -> GPIO2, DS3231 32K -> GPIO15 (output disabled in setup()).

#include <Arduino.h>
#include <Wire.h>
#include <SPI.h>
#include <SD.h>
#include <Preferences.h>
#include <RTClib.h>
#include <TinyGPSPlus.h>
#include <Adafruit_INA219.h>

#include "mbedtls/pk.h"
#include "mbedtls/ecp.h"
#include "mbedtls/ecdsa.h"
#include "mbedtls/sha256.h"
#include "mbedtls/entropy.h"
#include "mbedtls/ctr_drbg.h"

#ifndef WITNESS_INTERVAL_MINUTES
#define WITNESS_INTERVAL_MINUTES 5
#endif

static const int PIN_SDA = 21, PIN_SCL = 22;
static const int PIN_GPS_RX = 16, PIN_GPS_TX = 17;
static const int PIN_SD_SCK = 18, PIN_SD_MISO = 4, PIN_SD_MOSI = 23, PIN_SD_CS = 5;
static const int PIN_RTC_SQW = 2;
static const char *LOG_PATH = "/witness.csv";
static const char *KEY_PATH = "/pubkey.pem";
static const char *HEADER =
    "seq,interval_start_utc,interval_minutes,samples,mean_kw,energy_wh,mean_bus_v,"
    "gps_valid,gps_age_s,rtc_minus_gps_s,boot,rtc_adjusts,prev_hash,sig";

RTC_DS3231 rtc;
TinyGPSPlus gps;
Adafruit_INA219 ina;
Preferences prefs;

static mbedtls_pk_context key;
static mbedtls_entropy_context entropy;
static mbedtls_ctr_drbg_context drbg;

static volatile uint32_t ticks = 0;
static void IRAM_ATTR onTick() { ticks++; }

// Interval accumulator.
static uint32_t seq = 0;
static uint32_t intervalStart = 0;  // unix seconds, UTC
static uint32_t samples = 0;
static double energyWh = 0, busVSum = 0;
static char prevHash[65] = "0000000000000000000000000000000000000000000000000000000000000000";

// GNSS discipline state.
static uint32_t lastGpsEpoch = 0;   // RTC time at which GNSS time was last valid
static long lastOffsetS = 0;        // RTC minus GNSS at that moment
static bool gpsEverValid = false;
static long agreeOffset = 0;        // candidate correction awaiting confirmation
static int agreeCount = 0;          // consecutive fixes agreeing on that correction
static uint32_t rtcAdjusts = 0;     // corrections applied since boot (signed into every record)
static uint32_t bootCount = 0;      // NVS counter, so a restarted chain is visible
static bool keyOk = false;

static void toHex(const uint8_t *in, size_t n, char *out) {
  static const char *d = "0123456789abcdef";
  for (size_t i = 0; i < n; i++) { out[2 * i] = d[in[i] >> 4]; out[2 * i + 1] = d[in[i] & 15]; }
  out[2 * n] = 0;
}

static void sha256Hex(const char *s, char *out) {
  uint8_t h[32];
  mbedtls_sha256_ret((const unsigned char *)s, strlen(s), h, 0);
  toHex(h, 32, out);
}

static bool loadOrCreateKey() {
  mbedtls_pk_init(&key);
  mbedtls_entropy_init(&entropy);
  mbedtls_ctr_drbg_init(&drbg);
  const char *pers = "witness-dc-logger";
  if (mbedtls_ctr_drbg_seed(&drbg, mbedtls_entropy_func, &entropy, (const unsigned char *)pers, strlen(pers)) != 0) return false;

  size_t len = prefs.getBytesLength("key");
  if (len > 0) {
    uint8_t der[256];
    prefs.getBytes("key", der, len);
    if (mbedtls_pk_parse_key(&key, der, len, NULL, 0) == 0) return true;
    // A stored key that no longer parses is never replaced silently: a new key would
    // start a chain a verifier pinned to the old public key cannot tell from a forgery.
    Serial.println("stored key unreadable; refusing to generate a new one");
    return false;
  }
  if (mbedtls_pk_setup(&key, mbedtls_pk_info_from_type(MBEDTLS_PK_ECKEY)) != 0) return false;
  if (mbedtls_ecp_gen_key(MBEDTLS_ECP_DP_SECP256R1, mbedtls_pk_ec(key), mbedtls_ctr_drbg_random, &drbg) != 0) return false;
  uint8_t buf[256];
  int n = mbedtls_pk_write_key_der(&key, buf, sizeof(buf));  // written at the end of buf
  if (n <= 0) return false;
  prefs.putBytes("key", buf + sizeof(buf) - n, n);
  return true;
}

static void writePublicKey() {
  unsigned char pem[256];
  if (mbedtls_pk_write_pubkey_pem(&key, pem, sizeof(pem)) != 0) return;
  Serial.printf("public key:\n%s", (const char *)pem);
  // A convenience copy only: verifiers must use the key recorded when the device was
  // provisioned, never this file, which sits beside the data it would authenticate.
  File f = SD.open(KEY_PATH, FILE_WRITE);
  if (f) { f.print((const char *)pem); f.close(); }
}

static bool signHex(const char *msg, char *out, size_t outSize) {
  uint8_t h[32], sig[MBEDTLS_ECDSA_MAX_LEN];
  size_t sigLen = 0;
  mbedtls_sha256_ret((const unsigned char *)msg, strlen(msg), h, 0);
  if (mbedtls_pk_sign(&key, MBEDTLS_MD_SHA256, h, sizeof(h), sig, &sigLen, mbedtls_ctr_drbg_random, &drbg) != 0) return false;
  if (2 * sigLen + 1 > outSize) return false;
  toHex(sig, sigLen, out);
  return true;
}

// Resume the chain after a reboot: take seq and hash from the last line on the card.
static void resumeChain() {
  if (!SD.exists(LOG_PATH)) {
    File f = SD.open(LOG_PATH, FILE_WRITE);
    if (f) { f.println(HEADER); f.close(); }
    return;
  }
  File f = SD.open(LOG_PATH, FILE_READ);
  if (!f) return;
  String last, line;
  while (f.available()) {
    line = f.readStringUntil('\n');
    line.trim();
    if (line.length() > 0 && isDigit(line[0])) last = line;
  }
  f.close();
  if (last.length() == 0) return;
  seq = (uint32_t)last.substring(0, last.indexOf(',')).toInt() + 1;
  sha256Hex(last.c_str(), prevHash);
}

static void isoUtc(uint32_t t, char *out) {
  DateTime d(t);
  sprintf(out, "%04d-%02d-%02dT%02d:%02d:%02dZ", d.year(), d.month(), d.day(), d.hour(), d.minute(), d.second());
}

static void closeInterval() {
  if (samples == 0 || !keyOk) return;
  const double hours = WITNESS_INTERVAL_MINUTES / 60.0;
  char ts[24];
  isoUtc(intervalStart, ts);
  char body[256];
  long gpsAge = gpsEverValid ? (long)(intervalStart + WITNESS_INTERVAL_MINUTES * 60 - lastGpsEpoch) : -1;
  snprintf(body, sizeof(body), "%lu,%s,%d,%lu,%.6f,%.4f,%.3f,%d,%ld,%ld,%lu,%lu,%s",
           (unsigned long)seq, ts, WITNESS_INTERVAL_MINUTES, (unsigned long)samples,
           energyWh / hours / 1000.0, energyWh, busVSum / samples,
           gpsEverValid ? 1 : 0, gpsAge, gpsEverValid ? lastOffsetS : 0L,
           (unsigned long)bootCount, (unsigned long)rtcAdjusts, prevHash);
  char sig[2 * MBEDTLS_ECDSA_MAX_LEN + 1];
  if (!signHex(body, sig, sizeof(sig))) { Serial.println("sign failed; record not written"); return; }
  String line = String(body) + "," + sig;
  File f = SD.open(LOG_PATH, FILE_APPEND);
  if (!f) { Serial.println("SD append failed; record not written"); return; }
  f.println(line);
  f.close();
  Serial.println(line);
  sha256Hex(line.c_str(), prevHash);
  seq++;
}

static void disciplineFromGps(uint32_t rtcNow) {
  if (!(gps.date.isValid() && gps.time.isValid() && gps.time.age() < 1500 && gps.date.year() >= 2024)) return;
  DateTime g(gps.date.year(), gps.date.month(), gps.date.day(), gps.time.hour(), gps.time.minute(), gps.time.second());
  long offset = (long)rtcNow - (long)g.unixtime();
  gpsEverValid = true;
  lastGpsEpoch = rtcNow;
  lastOffsetS = offset;
  // NMEA arrives after the second it names, so only a gap of two seconds or more is
  // corrected, and only after three consecutive fixes agree on it (a single spoofed or
  // garbled sentence cannot move the clock). The clock is never moved back into an
  // interval that is already open, so a signed interval start cannot be reused.
  if (offset > -2 && offset < 2) { agreeCount = 0; return; }
  if (agreeCount > 0 && labs(offset - agreeOffset) <= 1) agreeCount++;
  else { agreeOffset = offset; agreeCount = 1; }
  if (agreeCount < 3) return;
  agreeCount = 0;
  if (intervalStart != 0 && g.unixtime() < intervalStart) {
    Serial.printf("GNSS would move the clock back %ld s into a recorded interval; not applied\n", offset);
    return;
  }
  rtc.adjust(g);
  rtcAdjusts++;
  Serial.printf("rtc set from GNSS, offset was %ld s\n", offset);
}

void setup() {
  Serial.begin(115200);
  Wire.begin(PIN_SDA, PIN_SCL);
  Serial2.begin(9600, SERIAL_8N1, PIN_GPS_RX, PIN_GPS_TX);
  SPI.begin(PIN_SD_SCK, PIN_SD_MISO, PIN_SD_MOSI, PIN_SD_CS);

  if (!rtc.begin()) Serial.println("DS3231 not found");
  rtc.disable32K();
  rtc.writeSqwPinMode(DS3231_SquareWave1Hz);
  if (!ina.begin()) Serial.println("INA219 not found");
  if (!SD.begin(PIN_SD_CS)) Serial.println("SD card not found");
  prefs.begin("witness", false);
  keyOk = loadOrCreateKey();
  if (!keyOk) Serial.println("key setup failed; no records will be written");
  bootCount = prefs.getUInt("boots", 0) + 1;
  prefs.putUInt("boots", bootCount);
  if (keyOk) writePublicKey();
  resumeChain();

  pinMode(PIN_RTC_SQW, INPUT_PULLUP);  // SQW is open drain
  attachInterrupt(digitalPinToInterrupt(PIN_RTC_SQW), onTick, FALLING);
}

void loop() {
  while (Serial2.available()) gps.encode(Serial2.read());

  static uint32_t seen = 0;
  if (ticks == seen) return;
  seen = ticks;

  uint32_t now = rtc.now().unixtime();
  disciplineFromGps(now);

  uint32_t slot = now - now % (WITNESS_INTERVAL_MINUTES * 60);
  if (intervalStart == 0) intervalStart = slot;
  if (slot != intervalStart) {
    closeInterval();
    intervalStart = slot;
    samples = 0;
    energyWh = 0;
    busVSum = 0;
  }
  float busV = ina.getBusVoltage_V() + ina.getShuntVoltage_mV() / 1000.0f;
  float mA = ina.getCurrent_mA();
  energyWh += (busV * mA / 1000.0) / 3600.0;  // one-second sample
  busVSum += busV;
  samples++;
}
