const priceFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
})

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
})

function parseDate(value?: string | Date | null) {
  if (!value) {
    return null
  }

  const date = value instanceof Date ? value : new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

export function formatPrice(value: number) {
  return priceFormatter.format(Number.isFinite(value) ? value : 0)
}

export function formatCurrency(value: number) {
  return formatPrice(value)
}

export function formatDate(value?: string | Date | null) {
  const date = parseDate(value)

  return date ? dateFormatter.format(date) : "—"
}

export function formatDateTime(value?: string | Date | null) {
  const date = parseDate(value)

  return date ? dateTimeFormatter.format(date) : "—"
}

export function getInitials(
  name?: string | null,
  email?: string | null
) {
  const source = (name?.trim() || email?.trim() || "").replace(/@.*/, "")

  if (!source) {
    return "U"
  }

  const parts = source.split(/[\s._-]+/).filter(Boolean)

  if (parts.length === 0) {
    return "U"
  }

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase()
  }

  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}
