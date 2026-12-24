import { z } from 'zod';
import { AgentVendorSchema } from './agents';
import { TeamIdSchema, AgentIdSchema, IsoDateTimeSchema } from '../ids';

export const BudgetMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const BudgetScopeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('team'), teamId: TeamIdSchema }),
  z.object({ kind: z.literal('vendor'), vendor: AgentVendorSchema }),
]);
export const MonthlyBudgetSchema = z.object({
  id: z.string().min(1),
  scope: BudgetScopeSchema,
  month: BudgetMonthSchema,
  limitUsd: z.number().finite().positive(),
  hardStop: z.boolean(),
  updatedAt: IsoDateTimeSchema,
});
export type MonthlyBudget = z.infer<typeof MonthlyBudgetSchema>;
export const BudgetStatusSchema = z.object({
  budget: MonthlyBudgetSchema,
  spentUsd: z.number().finite().nonnegative(),
  forecastUsd: z.number().finite().nonnegative(),
  burnPct: z.number().finite().nonnegative(),
  forecastPct: z.number().finite().nonnegative(),
  level: z.enum(['ok', 'warning', 'exceeded']),
  daysElapsed: z.number().int().nonnegative(),
  daysInMonth: z.number().int().min(28).max(31),
});
export type BudgetStatus = z.infer<typeof BudgetStatusSchema>;
export const BudgetAlertSchema = z.object({
  id: z.string().min(1),
  budgetId: z.string().min(1),
  threshold: z.union([z.literal(80), z.literal(100)]),
  at: IsoDateTimeSchema,
  spentUsd: z.number().finite().nonnegative(),
  limitUsd: z.number().finite().positive(),
  scope: BudgetScopeSchema,
});
export type BudgetAlert = z.infer<typeof BudgetAlertSchema>;
export const InvoiceLineSchema = z.object({
  vendor: AgentVendorSchema,
  month: BudgetMonthSchema,
  amountUsd: z.number().finite().nonnegative(),
  invoiceId: z.string().min(1),
  description: z.string().optional(),
});
export type InvoiceLine = z.infer<typeof InvoiceLineSchema>;
export const ReconciliationRowSchema = z.object({
  vendor: AgentVendorSchema,
  month: BudgetMonthSchema,
  invoicedUsd: z.number().finite().nonnegative(),
  ledgerUsd: z.number().finite().nonnegative(),
  deltaUsd: z.number().finite(),
  deltaPct: z.number().finite().nullable(),
  status: z.enum(['matched', 'over', 'under']),
});
export type ReconciliationRow = z.infer<typeof ReconciliationRowSchema>;
export const CostPerChangeRowSchema = z.object({
  month: BudgetMonthSchema,
  teamId: TeamIdSchema,
  agentId: AgentIdSchema,
  vendor: AgentVendorSchema,
  mergedChanges: z.number().int().nonnegative(),
  costUsd: z.number().finite().nonnegative(),
  costPerChangeUsd: z.number().finite().nonnegative(),
});
export type CostPerChangeRow = z.infer<typeof CostPerChangeRowSchema>;
