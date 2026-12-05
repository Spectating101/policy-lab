#!/usr/bin/env bash
# Rehearse the full SPK mint v4 deploy + pipeline bundle on a local Hardhat fork of Sepolia.
# Never broadcasts to real Sepolia: all transactions hit http://127.0.0.1:8547 (--network forked).
set -euo pipefail

TMP_DIR="$(mktemp -d)"
NODE_PID=""

cleanup() {
  if [[ -n "$NODE_PID" ]] && kill -0 "$NODE_PID" 2>/dev/null; then
    kill "$NODE_PID" 2>/dev/null || true
    wait "$NODE_PID" 2>/dev/null || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

SEPOLIA_URL="${SEPOLIA_RPC:-https://ethereum-sepolia-rpc.publicnode.com}"
echo "Starting Hardhat Sepolia fork on 127.0.0.1:8547..."
npx hardhat node --fork "$SEPOLIA_URL" --port 8547 > "$TMP_DIR/hardhat-node.log" 2>&1 &
NODE_PID=$!

READY=0
for _ in $(seq 1 60); do
  if ! kill -0 "$NODE_PID" 2>/dev/null; then
    echo "Hardhat node exited early:" >&2
    cat "$TMP_DIR/hardhat-node.log" >&2
    exit 1
  fi
  if node -e 'fetch("http://127.0.0.1:8547",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_blockNumber",params:[]})}).then(r=>r.ok?process.exit(0):process.exit(1)).catch(()=>process.exit(1))'; then
    READY=1
    break
  fi
  sleep 1
done

if [[ "$READY" -ne 1 ]]; then
  echo "Timed out waiting for Hardhat fork node on 127.0.0.1:8547" >&2
  cat "$TMP_DIR/hardhat-node.log" >&2
  exit 1
fi

echo "Running pipeline demo into $TMP_DIR/pipeline..."
node scripts/spk_pipeline.mjs run \
  --claims examples/fleet/claims.json \
  --workloads examples/fleet/workloads.json \
  --irradiance examples/fleet/irradiance.json \
  --attestations examples/fleet/attestations.json \
  --record-issuers examples/fleet/record_issuers.json \
  --reconciliations examples/fleet/reconciliations.json \
  --storage examples/fleet/storage.json \
  --retailers examples/fleet/retailers.json \
  --out "$TMP_DIR/pipeline"

# Default Hardhat accounts #0..#4 (fork-only local keys; never used on real Sepolia).
echo "Deploying SPK mint v4 stack to --network forked..."
SPK_DEMO_MODE=yes \
SPK_REGISTRAR=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 \
SPK_ATTESTORS=0x70997970C51812dc3A010C7d01b50e0d17dc79C8,0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC \
SPK_GUARDIAN=0x90F79bf6EB2c4f870365E785982E1f101E93b906 \
SPK_PROPOSERS=0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65 \
SPK_THRESHOLD=2 \
npx hardhat run scripts/deploy_spk_mint_v4.js --network forked

echo "Running SPK v4 rehearsal on --network forked..."
SPK_MANIFEST=deployments/spk_mint_v4.forked.json \
SPK_BUNDLE="$TMP_DIR/pipeline/bundle.json" \
npx hardhat run scripts/spk_v4_rehearsal.js --network forked

echo "=== Rehearsal summary ==="
cat "$TMP_DIR/pipeline/rehearsal.json"
