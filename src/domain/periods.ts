export interface YearGroup {
  year: number
  count: number
  months: { month: number; count: number }[]
}

const monthFormat = new Intl.DateTimeFormat('es-ES', { month: 'long', timeZone: 'UTC' })
const longDate = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
})

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase('es') + text.slice(1)

/** Fecha local de hoy. `toISOString` daría el día anterior o siguiente según la zona. */
export function today(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function isValidDate(date: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match || Number(match[1]) < 1990) return false
  const parsed = new Date(`${date}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date)
}

export const yearOf = (date: string): number => Number(date.slice(0, 4))
export const monthOf = (date: string): number => Number(date.slice(5, 7))

export const monthName = (month: number): string =>
  capitalize(monthFormat.format(new Date(Date.UTC(2024, month - 1, 1))))

/** `2025-08-31` → `31/08/2025` */
export const formatDate = (date: string): string =>
  isValidDate(date) ? date.split('-').reverse().join('/') : ''

export const formatLongDate = (date: string): string =>
  isValidDate(date) ? longDate.format(new Date(`${date}T00:00:00Z`)) : ''

/** Agrupa por fecha de emisión; los años y meses existen solo si tienen facturas. */
export function groupByPeriod(dates: string[]): YearGroup[] {
  const years = new Map<number, Map<number, number>>()
  for (const date of dates) {
    if (!isValidDate(date)) continue
    const months = years.get(yearOf(date)) ?? new Map<number, number>()
    months.set(monthOf(date), (months.get(monthOf(date)) ?? 0) + 1)
    years.set(yearOf(date), months)
  }
  return [...years]
    .sort(([a], [b]) => b - a)
    .map(([year, months]) => ({
      year,
      count: [...months.values()].reduce((sum, count) => sum + count, 0),
      months: [...months].sort(([a], [b]) => a - b).map(([month, count]) => ({ month, count })),
    }))
}
