"use client"

import { useState, useRef, useEffect } from "react"
import Link from "next/link"
import { useApiService } from "@/lib/api-services"
import { useAuth } from "@/lib/auth-context"
import { toast } from "sonner"
import { BloodTypeIcon } from "@/components/site/blood-type-icon"
import { Loader2 } from "lucide-react"

export default function CreateDonationRequestPage() {
  const { data: session, isLoading } = useAuth()
  const { withLoading, error, loading } = useApiService()
  const [form, setForm] = useState({
    bloodType: "A+" as string,
    unitsRequested: 1 as number,
    hospital: "" as string,
    urgency: "medium" as "low" | "medium" | "high" | "critical",
    notes: "" as string,
  })
  const [submitting, setSubmitting] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  if (!session?.user) {
    const router = useRouter()
    router.push("/sign-in?redirect=/dashboard/donor/create")
    return null
  }

  // Initialize blood types
  const BLOOD_TYPES = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]

  // Set default blood type based on common types
  useEffect(() => {
    // In a real app, we'd fetch the user's blood type from their profile
    setForm((prev) => ({ ...prev, bloodType: "O-" }))
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)

    withLoading(
      apiService
        .createDonationRequest(form)
        .then((result) => {
          if (!result.error && result.data) {
            toast.success("Donation request created successfully!")
            const router = useRouter()
            router.push("/dashboard/donor")
          }
        })
        .catch((e) => {
          toast.error("Failed to create donation request. Please try again.")
          console.error(e)
        })
    )()

    setSubmitting(false)
  }

  return (
    <section className="py-6 bg-background text-foreground">
      <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8">
        {isLoading && (
          <div className="min-h-[50vh] flex items-center justify-center">
            <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-primary"></div>
            <p className="mt-4 text-lg">Creating Your Request...</p>
          </div>
        }}

        {error && (
          <div className="p-6 bg-red-50 border-l-4 border-red-500 rounded-md mb-6">
            <p className="text-red-600">{error}</p>
          </div>
        )}

        <div className="p-8 bg-card rounded-2xl border border-border/50 backdrop-blur">
          <h2 className="text-2xl font-semibold tracking-[-0.03em] mb-6">
            Create Donation Request
          </h2>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-2">
                Blood Type
              </label>
              <div className="grid grid-cols-4 gap-2">
                {BLOOD_TYPES.map((bt) => (
                  <button
                    key={bt}
                    type="button"
                    className={cn(
                      "rounded-xl border bg-primary/10 text-primary px-3 py-1.5 text-sm font-medium transition-all hover:bg-primary/20 focus-visible:ring-2 focus-visible:ring-primary/35",
                      form.bloodType === bt
                        ? "border-primary bg-primary text-primary-foreground"
                        : ""
                    )}
                    onClick={() => setForm((prev) => ({ ...prev, bloodType: bt }))}
                  >
                    {bt}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-muted-foreground/60">
                Most needed types: O-, O+, AB+
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-2">
                Units Requested
              </label>
              <input
                type="number"
                value={form.unitsRequested}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, unitsRequested: Number(e.target.value) }))
                }
                min="1"
                max="10"
                step="1"
                className="w-full rounded-xl border border-bg-background bg-background px-4 py-3 text-sm shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary"
                placeholder="1"
                required
              />
              <p className="mt-1 text-xs text-muted-foreground/60">
                Each unit can save up to 3 lives
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-2">
                Hospital
              </label>
              <input
                type="text"
                value={form.hospital}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, hospital: e.target.value }))
                }
                placeholder="e.g. General Hospital, City"
                className="w-full rounded-xl border border-bg-background bg-background px-4 py-3 text-sm shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-2">
                Urgency Level
              </label>
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  className={cn(
                    "rounded-xl border bg-primary/10 text-primary px-3 py-1.5 text-sm font-medium transition-all hover:bg-primary/20 focus-visible:ring-2 focus-visible:ring-primary/35",
                    form.urgency === "critical"
                      ? "border-primary bg-primary text-primary-foreground"
                      : ""
                  )}
                  onClick={() =>
                    setForm((prev) => ({ ...prev, urgency: "critical" }))
                  }
                >
                  Critical
                </button>
                <button
                  type="button"
                  className={cn(
                    "rounded-xl border bg-primary/10 text-primary px-3 py-1.5 text-sm font-medium transition-all hover:bg-primary/20 focus-visible:ring-2 focus-visible:ring-primary/35",
                    form.urgency === "high"
                      ? "border-primary bg-primary text-primary-foreground"
                      : ""
                  )}
                  onClick={() =>
                    setForm((prev) => ({ ...prev, urgency: "high" }))
                  }
                >
                  High
                </button>
                <button
                  type="button"
                  className={cn(
                    "rounded-xl border bg-primary/10 text-primary px-3 py-1.5 text-sm font-medium transition-all hover:bg-primary/20 focus-visible:ring-2 focus-visible:ring-primary/35",
                    form.urgency === "medium"
                      ? "border-primary bg-primary text-primary-foreground"
                      : ""
                  )}
                  onClick={() =>
                    setForm((prev) => ({ ...prev, urgency: "medium" }))
                  }
                >
                  Medium
                </button>
                <button
                  type="button"
                  className={cn(
                    "rounded-xl border bg-primary/10 text-primary px-3 py-1.5 text-sm font-medium transition-all hover:bg-primary/20 focus-visible:ring-2 focus-visible:ring-primary/35",
                    form.urgency === "low"
                      ? "border-primary bg-primary text-primary-foreground"
                      : ""
                  )}
                  onClick={() =>
                    setForm((prev) => ({ ...prev, urgency: "low" }))
                  }
                >
                  Low
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-2">
                Additional Notes (Optional)
              </label>
              <textarea
                value={form.notes}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, notes: e.target.value }))
                }
                rows={3}
                className="w-full rounded-xl border border-bg-background bg-background px-4 py-3 text-sm shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary resize-none"
                placeholder="Any additional information about the request..."
                aria-describedby="notes-help"
              />
              <p id="notes-help" className="mt-1 text-xs text-muted-foreground/60">
                Include any special requirements or time-sensitive details
              </p>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-primary py-3 px-4 text-lg font-medium text-white shadow-[0_4px_12px_-2px_rgba(185,28,28,0.9)] transition-all hover:brightness-110 hover:shadow-[0_20px_38px_-16px_rgba(185,28,28,0.8)] focus-visible:ring-3 focus-visible:ring-primary/35 disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 me-2 animate-spin" />
                  Creating Request…
                </>
              ) : (
                "Submit Donation Request"
              )}
            </button>
          </form>
        </div>
      </div>
    </section>
  )
}