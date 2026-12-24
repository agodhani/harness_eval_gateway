import { z } from 'zod';
import { TeamIdSchema } from '../ids';
import { AgentVendorSchema } from '../entities/agents';
import {
  BudgetMonthSchema,
  MonthlyBudgetSchema,
  BudgetStatusSchema,
  BudgetAlertSchema,
  ReconciliationRowSchema,
} from '../entities/budgets';

export const BudgetMonthQuerySchema = z.object({
  month: BudgetMonthSchema.optional(),
});
export const ListBudgetsResponseSchema = z.object({
  budgets: BudgetStatusSchema.array(),
});
export const UpsertBudgetBodySchema = MonthlyBudgetSchema.omit({
  id: true,
  updatedAt: true,
});
export const UpsertBudgetResponseSchema = MonthlyBudgetSchema;
export const ListBudgetAlertsResponseSchema = z.object({
  alerts: BudgetAlertSchema.array(),
});
export const CostPerChangeCsvResponseSchema = z.string();
export const ImportBillingBodySchema = z
  .union([z.string(), z.object({ csv: z.string() })])
  .transform((body) => (typeof body === 'string' ? body : body.csv));
export const CostPerChangeQuerySchema = BudgetMonthQuerySchema.extend({
  teamId: TeamIdSchema.optional(),
  vendor: AgentVendorSchema.optional(),
});
export const ReconciliationResponseSchema = z.object({
  rows: ReconciliationRowSchema.array(),
});
export type BudgetMonthQuery = z.infer<typeof BudgetMonthQuerySchema>;
export type ListBudgetsResponse = z.infer<typeof ListBudgetsResponseSchema>;
export type UpsertBudgetBody = z.infer<typeof UpsertBudgetBodySchema>;
export type UpsertBudgetResponse = z.infer<typeof UpsertBudgetResponseSchema>;
export type ListBudgetAlertsResponse = z.infer<
  typeof ListBudgetAlertsResponseSchema
>;
export type ReconciliationResponse = z.infer<
  typeof ReconciliationResponseSchema
>;
