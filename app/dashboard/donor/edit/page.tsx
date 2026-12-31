"use client"

import { useState, useRef, useEffect } from "react"
import Link from "next/link"
import { useApiService } from "@/lib/api-services"
import { useAuth } from "@/lib/auth-context"
import { toast } from "sonner"
import { BloodTypeIcon } from "@/components/site/blood-type-icon"
import { Loader2, X } from "lucide-react"

export default function EditDonationRequestPage({ params }: { params: { id: string } }) {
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
  const id = params.id

  if (!session?.user) {
    const router = useRouter()
    router.push("/sign-in")
    return null
  }

  // Fetch the specific request to edit
  useEffect(() => {
    withLoading(
      apiService.getDonationRequests({}).then((result) => {
        if (!result.error && result.data) {
          const request = result.data.find((r: any) => r.id === id)
          if (request) {
            setForm({
              bloodType: request.bloodType,
              unitsRequested: request.unitsRequested,
              hospital: request.hospital,
              urgency: request.urgency,
              notes: request.notes || "",
            })
          }
        }
      })
    )
  }, [id, withLoading])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)

    withLoading(
      apiService.updateDonationRequest(id, form).then((result) => {
        if (!result.error && result.data) {
          toast.success("Donation request updated successfully!")
          const router = useRouter()
          router.push("/dashboard/donor/my-requests")
        }
      })
    )()

    setSubmitting(false)
  }

  if (isLoading || loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-primary"></div>
        <p className="mt-4 text-lg">Loading Request...</p>
      </div>
    )
  }

  // Check if request belongs to user
  if (!session?.user) {
    const router = useRouter()
    router.push("/sign-in")
    return null
  }

  return (
    <section className="py-6 bg-background text-foreground">
      <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8">
        {isLoading && (
          <div className="min-h-[50vh] flex items-center justify-center">
            <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-primary"></div>
            <p className="mt-4 text-lg">Loading Request...</p>
          </div>
        )}

        {error && (
          <div className="p-6 bg-red-50 border-l-4 border-red-500 rounded-md mb-6">
            <p className="text-red-600">{error}</p>
          </div>
        )}

        <div className="p-8 bg-card rounded-2xl border border-border/50 backdrop-blur">
          <h2 className="text-2xl font-semibold tracking-[-0.03em] mb-6">
            Edit Donation Request
          </h2>

          <p className="text-muted-foreground text-sm mb-6">
            Modify your donation request details
          </p>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-2">
                Blood Type
              </label>
              <div className="grid grid-cols-4 gap-2">
                ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((bt) => (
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
                required
              />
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
                  onClick={() => setForm((prev) => ({ ...prev, urgency: "critical" }))}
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
                  onClick={() => setForm((prev) => ({ ...prev, urgency: "high" }))}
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
                  onClick={() => setForm((prev) => ({ ...prev, urgency: "medium" }))}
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
                  onClick={() => setForm((prev) => ({ ...prev, urgency: "low" }))}
                >
                  Low
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-2">
                Additional Notes
              </label>
              <textarea
                value={form.notes}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, notes: e.target.value }))
                }
                rows={3}
                className="w-full rounded-xl border border-bg-background bg-background px-4 py-3 text-sm shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary resize-none"
                placeholder="Update any additional information..."
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-primary py-3 px-4 text-lg font-medium text-white shadow-[0_4px_12px_-2px_rgba(185,28,28,0.9)] transition-all hover:brightness-110 hover:shadow-[0_20px_38px_-16px_rgba(185,28,28,0.8)] focus-visible:ring-3 focus-visible:ring-primary/35 disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 me-2 animate-spin" />
                  Updating Request…
                </>
              ) : (
                "Update Donation Request"
              )}
            </button>
          </form>
        </div>
      </div>
    </section>
  )
}