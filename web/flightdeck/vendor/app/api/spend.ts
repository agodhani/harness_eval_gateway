import {
  CostPerChangeRowSchema,
  type CostPerChangeRow,
} from '@flightdeck/contracts';

export const COST_CSV_HEADER =
  'month,teamId,agentId,vendor,mergedChanges,costUsd,costPerChangeUsd';
export function parseCostPerChangeCsv(csv: string): CostPerChangeRow[] {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  if (header !== COST_CSV_HEADER)
    throw new Error('Unexpected cost export columns');
  return lines.map((line) => {
    const [
      month,
      teamId,
      agentId,
      vendor,
      mergedChanges,
      costUsd,
      costPerChangeUsd,
    ] = line.split(',');
    return CostPerChangeRowSchema.parse({
      month,
      teamId,
      agentId,
      vendor,
      mergedChanges: Number(mergedChanges),
      costUsd: Number(costUsd),
      costPerChangeUsd: Number(costPerChangeUsd),
    });
  });
}
