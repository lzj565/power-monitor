import type { Point } from "./readings"
function quarterHourKey(time: string) {
  const quarter = Math.floor(Number(time.slice(14, 16)) / 15)
  return time.slice(0, 13) + ":" + quarter + time.slice(19)
}

export function peakPowerByQuarterHour(data: Point[]): Point[] {
  const peaks: Point[] = []
  let bucket = ""
  for (const point of data) {
    if (point.watts == null) {
      peaks.push(point)
      bucket = ""
      continue
    }

    const nextBucket = quarterHourKey(point.time)
    if (nextBucket !== bucket) {
      peaks.push(point)
      bucket = nextBucket
    } else if (point.watts > peaks[peaks.length - 1].watts!) {
      peaks[peaks.length - 1] = point
    }
  }
  return peaks
}

export function averagePowerByQuarterHour(data: Point[]): Point[] {
  const averages: Point[] = []
  let bucket = ""
  let count = 0
  let sum = 0
  let firstTime = ""

  const flush = () => {
    if (count > 0) averages.push({ time: firstTime, watts: sum / count })
    count = 0
    sum = 0
  }

  for (const point of data) {
    if (point.watts == null) {
      flush()
      averages.push(point)
      continue
    }

    const nextBucket = quarterHourKey(point.time)
    if (nextBucket !== bucket) flush()
    if (count === 0) firstTime = point.time
    bucket = nextBucket
    count++
    sum += point.watts
  }

  flush()
  return averages
}
