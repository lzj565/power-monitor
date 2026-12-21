import { Alert } from "./Feedback"
export function RefreshStatus({
  reading,
}: {
  reading?: { error?: boolean; updatedAt?: number; retry: () => void }
}) {
  if (!reading?.error) return null
  return (
    <Alert retry={reading.retry}>
      {reading.updatedAt
        ? "刷新失败，显示 " +
          new Date(reading.updatedAt).toLocaleTimeString("zh-CN") +
          " 获取的数据。"
        : "加载失败，将自动重试。"}
    </Alert>
  )
}
