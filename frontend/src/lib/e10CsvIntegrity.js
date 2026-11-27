/** E10 compatibility entry point. Shared policy-neutral integrity implementation lives
 * in constraint-core and is used by both browser and CLI; no duplicate rule set.
 */
export {validateE10CsvInput,E10_PHYSICAL_MARGIN} from '../../../packages/constraint-core/src/evidence-integrity.js';
