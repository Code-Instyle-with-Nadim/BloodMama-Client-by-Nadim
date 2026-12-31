"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useApiService } from "@/lib/api-services"
import { useAuth } from "@/lib/auth-context"
import { toast } from "sonner"
import { TrendingUp, CreditCard, Banknote, Zap, Loader2 } from "lucide-react"

export default function FundingPage() {
  const { data: session, isLoading } = useAuth()
  const { withLoading, error, loading } = useApiService()
  const [records, setRecords] = useState([])
  const [amount, setAmount] = useState(0)
  const [description, setDescription] = useState("")
  const [currency, setCurrency] = useState("USD" as "USD" | "NGN" | "EUR")

  if (!session?.user) {
    const router = useRouter()
    router.push("/sign-in")
    return null
  }

  useEffect(() => {
    withLoading(
      apiService.getFundingRecords({}).then((result) => {
        if (!result.error && result.data) {
          setRecords(result.data)
        }
      })
    )
  }, [session, withLoading])

  if (isLoading || loading) {
    return (
      <div className="min-h-[400px] flex items-center justify-center">
        <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-primary"></div>
        <p className="mt-4 text-lg">Loading Funding Records...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-6 bg-red-50 border-l-4 border-red-500 rounded-md mb-6">
        <p className="text-red-600">{error}</p>
      </div>
    )
  }

  if (!session?.user) {
    return (
      <div className="min-h-svh flex items-center justify-center">
        <p className="text-foreground">Please sign in</p>
      </div>
    )
  }

  const handleDonate = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!amount || amount <= 0) {
      toast.error("Please enter a valid amount")
      return
    }

    if (!description.trim()) {
      toast.error("Please enter a description")
      return
    }

    withLoading(
      apiService.createFundingRecord({
        amount,
        currency,
        description: description.trim(),
      }).then((result) => {
        if (!result.error && result.data) {
          toast.success("Funding contribution recorded!")
          setAmount(0)
          setDescription("")
          setCurrency("USD")
          withLoading(
            apiService.getFundingRecords({}).then((r) => {
              if (!r.error && r.data) setRecords(r.data)
            })
          )()
        }
      })
    )()
  }

  return (
    <section className="py-6 bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <header className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <TrendingUp className="size-5 text-primary" />
              <span className="text-xl font-semibold">Funding</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-foreground/60">
                {session.user.name || "Supporter"}
              </span>
            </div>
          </div>
          <p className="text-muted-foreground text-sm">
            Support BloodMama's mission to save lives
          </p>
        </header>

        {/* Donate Form */}
        <div className="mb-8 rounded-xl bg-card border border-border/50 backdrop-blur p-6">
          <h3 className="text-lg font-medium mb-4">Support BloodMama</h3>
          <form onSubmit={handleDonate} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-2">
                Amount
              </label>
              <div className="relative">
                <span className="absolute left-0 top-1/2 -translate-y-1/2 text-foreground/40 text-xs">$</span>
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(Math.max(0, Number(e.target.value)))}
                  min="1"
                  step="5"
                  className="pl-10 py-2 rounded-lg border bg-background text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/35"
                  placeholder="0"
                  required
                />
              </div>
              <p className="mt-1 text-xs text-muted-foreground/60">
                Your contribution helps maintain our blood bank
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-2">
                Currency
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-sm font-medium transition-all",
                    currency === "USD"
                      ? "bg-primary text-primary-foreground"
                      : "border-border text-foreground/70 hover:bg-muted hover:text-foreground"
                  )}
                  onClick={() => setCurrency("USD")}
                >
                  USD
                </button>
                <button
                  type="button"
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-sm font-medium transition-all",
                    currency === "NGN"
                      ? "bg-primary text-primary-foreground"
                      : "border-border text-foreground/70 hover:bg-muted hover:text-foreground"
                  )}
                  onClick={() => setCurrency("NGN")}
                >
                  NGN
                </button>
                <button
                  type="button"
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-sm font-medium transition-all",
                    currency === "EUR"
                      ? "bg-primary text-primary-foreground"
                      : "border-border text-foreground/70 hover:bg-muted hover:text-foreground"
                  )}
                  onClick={() => setCurrency("EUR")}
                >
                  EUR
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-2">
                Message / Purpose
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value.trim())}
                rows={3}
                className="w-full rounded-xl border border-bg-background bg-background px-4 py-3 text-sm shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary resize-none"
                placeholder="e.g. Equipment maintenance, Blood bank supplies, etc."
                required
              />
            </div>

            <button
              type="submit"
              className="w-full rounded-xl bg-primary py-3 px-4 text-lg font-medium text-white shadow-[0_4px_12px_-2px_rgba(185,28,28,0.9)] transition-all hover:brightness-110 hover:shadow-[0_20px_38px_-16px_rgba(185,28,28,0.8)] focus-visible:ring-3 focus-visible:ring-primary/35 disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {amount > 0 && !description.trim() ? (
                "Please add a message"
              ) : amount <= 0 ? (
                "Enter an amount greater than 0"
              ) : (
                "Submit Contribution"
              )}
            </button>
          </form>
        </div>

        {/* Funding Records */}
        <div className="overflow-x-auto rounded-xl bg-card border border-border/50 backdrop-blur">
          <div className="flex items-center justify-between mb-4">
            <span className="text-sm text-foreground/60">Contribution History</span>
            <Link
              href="/funding"
              className="text-primary text-sm hover:underline"
            >
              Refresh
            </Link>
          </div>

          {records.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              <div className="text-4xl mb-4">💝</div>
              <p>No contributions yet</p>
              <p className="mt-2">
                Be the first to contribute and support BloodMama's mission
              </p>
            </div>
          ) : (
            <table className="w-full min-w-max">
              <thead>
                <tr className="border-b border-border/50">
                  <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Amount</th>
                  <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Currency</th>
                  <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Purpose</th>
                  <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Date</th>
                  <th className="text-right text-xs font-medium text-foreground/60 px-6 py-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {records.map((record: any) => (
                  <tr key={record.id} className="border-b border-border/50 hover:bg-background">
                    <td className="px-6 py-4">
                      {record.amount} {record.currency}
                    </td>
                    <td className="px-6 py-4">
                      {record.currency}
                    </td>
                    <td className="px-6 py-4">
                      {record.description}
                    </td>
                    <td className="px-6 py-4">
                      {new Date(record.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4">
                      <span className={cn(
                        "px-2 py-1 rounded text-xs font-medium",
                        record.status === "completed"
                          ? "bg-green-100 text-green-600"
                          : "bg-blue-100 text-blue-600"
                      )}>
                        {record.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  )
}