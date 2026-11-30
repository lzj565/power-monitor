export type UsageMetric = "energy" | "cost"

export const usageUnits = { energy: "kWh", cost: "元" }

export function formatUsage(value: number | null, metric: UsageMetric) {
  if (value == null) return "—"
  return metric === "cost"
    ? value.toFixed(2)
    : value.toLocaleString("zh-CN", { maximumFractionDigits: 3 })
}
