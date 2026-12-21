import { Card } from "@/components/ui/card"
import { Skeleton } from "./Feedback"

type MetricProps = {
  label: string
  value: string
  unit: string
  note?: string
  tone?: string
  loading?: boolean
}
export function Metric({
  label,
  value,
  unit,
  note,
  tone,
  loading,
}: MetricProps) {
  if (loading) return <Skeleton />
  return (
    <Card className="metric">
      <div className="metric-label" data-tone={tone}>
        {label}
      </div>
      <div className="metric-value">
        <strong>{value}</strong> <span>{unit}</span>
      </div>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
    </Card>
  )
}
