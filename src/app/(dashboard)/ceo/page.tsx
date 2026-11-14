import { CeoDashboard } from "@/components/dashboard/ceo-dashboard";
import {
  getDashboardAlerts,
  getOtherIncomeTop,
  getOtherSummary,
  getProfitByDay,
  getReceivablesSplit,
  getRevenueByDay,
  getTopSellingMedicines,
} from "@/lib/actions/dashboard";
import { presetToRange } from "@/lib/date-ranges";

export default async function CeoDashboardPage() {
  const { from, to } = presetToRange("month");
  const [alerts, revenue, profit, topMedicines, otherSummary, otherTop, receivables] = await Promise.all([
    getDashboardAlerts(),
    getRevenueByDay(from, to),
    getProfitByDay(from, to),
    getTopSellingMedicines(from, to, 10),
    getOtherSummary(from, to),
    getOtherIncomeTop(from, to, 10),
    getReceivablesSplit(),
  ]);

  return (
    <CeoDashboard
      alerts={alerts ?? null}
      initialRevenue={revenue.map((r) => ({ bucket: r.day, total: r.total, order_count: r.order_count }))}
      initialProfit={profit.reduce((s, p) => s + p.profit, 0)}
      initialTopMedicines={topMedicines}
      initialOther={{ summary: otherSummary ?? null, top: otherTop }}
      receivables={receivables}
    />
  );
}
