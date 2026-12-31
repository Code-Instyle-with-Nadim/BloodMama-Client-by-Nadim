"use client"

import { useState, useEffect, useParams } from "react"
import Link from "next/link"
import { useApiService } from "@/lib/api-services"
import { useAuth } from "@/lib/auth-context"
import { toast } from "sonner"
import { Calendar, Heart, Shield, TrendingUp, X, Check } from "lucide-react"

export default function DonationRequestDetailsPage() {
  const params = useParams()
  const { id } = params
  const { data: session, isLoading } = useAuth()
  const { withLoading, error, loading } = useApiService()
  const [request, setRequest] = useState(null)
  const [status, setStatus] = useState("pending")
  const [donorName, setDonorName] = useState("")
  const [units, setUnits] = useState(0)

  if (!session?.user) {
    const router = useRouter()
    router.push("/sign-in")
    return null
  }

  useEffect(() => {
    if (!id) return

    withLoading(
      apiService.getDonationRequests({}).then((result) => {
        if (!result.error && result.data) {
          const found = result.data.find((r: any) => r.id === id)
          if (found) {
            setRequest(found)
            setDonorName(found.donorName || "")
            setUnits(found.unitsRequested || 0)
            setStatus(found.status || "pending")
          }
        }
      })
    )
  }, [id, withLoading])

  if (isLoading || loading) {
    return (
      <div className="min-h-[500px] flex items-center justify-center">
        <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-primary"></div>
        <p className="mt-4 text-lg">Loading Request Details...</p>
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

  if (!request) {
    return (
      <div className="p-8 bg-card rounded-2xl border border-border/50 backdrop-blur text-center">
        <div className="text-4xl mb-4">📋</div>
        <h3 className="text-lg font-medium">Request not found</h3>
        <p className="text-muted-foreground">
          The donation request you're looking for could not be found.
        </p>
        <Link
          href="/donation-requests"
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary py-2 px-4 text-sm font-medium text-white transition-all hover:brightness-110"
        >
          <ArrowLeft className="size-3" />
          Back to Requests
        </Link>
      </div>
    )
  }

  return (
    <section className="py-6 bg-background text-foreground">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <header className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <Heart className="size-5 text-primary" />
              <span className="text-xl font-semibold">Request Details</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-foreground/60">
                {session.user.name || "Donor"}
              </span>
            </div>
          </div>
          <p className="text-muted-foreground text-sm">
            View and manage donation request details
          </p>
        </header>

        {/* Request Info Card */}
        <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur mb-8">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-medium text-foreground/60 uppercase tracking-wider">Blood Type</p>
              <p className="text-3xl font-semibold text-primary">{request.bloodType}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-foreground/60 uppercase tracking-wider">Units</p>
              <p className="text-3xl font-semibold">{request.unitsRequested}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-foreground/60 uppercase tracking-wider">Hospital</p>
              <p className="text-lg">{request.hospital}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-foreground/60 uppercase tracking-wider">Urgency</p>
              <p className={cn("text-lg", reqUrgency === "critical" ? "text-red-600" : reqUrgency === "high" ? "text-orange-600" : reqUrgency === "medium" ? "text-amber-600" : "text-green-600")}>
                {request.urgency}
              </p>
            </div>
          </div>
        </div>

        {/* Request Status */}
        <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur mb-8">
          <h4 className="text-sm font-medium text-foreground/60 uppercase tracking-wider mb-3">Current Status</h4>
          <div className="flex items-center gap-3">
            <span className="px-3 py-1 rounded text-sm font-medium bg-primary/10 text-primary">
              {status}
            </span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as "pending" | "available" | "reserved" | "completed" | "cancelled")}
              className="rounded-lg border border-bg-background bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/35"
            >
              <option value="pending">Pending</option>
              <option value="available">Available</option>
              <option value="reserved">Reserved</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {/* Donor Info */}
        {session.user.role === "admin" && (
          <div className="p-6 bg-card rounded-2xl border border-border/50 backdrop-blur mb-8">
            <h4 className="text-sm font-medium text-foreground/60 uppercase tracking-wider mb-3">Donor Information</h4>
            <div className="space-y-2">
              <p className="font-medium">{donorName}</p>
              <p className="text-sm text-muted-foreground">
                Donor since {/* Would show donor registration date */}
              </p>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="pt-6 border-t">
          <div className="flex gap-3">
            {/* Donor-specific actions */}
            {session.user.role === "donor" && (
              <div>
                <Link
                  href="/dashboard/donor/my-requests"
                  className="flex-1 rounded-xl bg-primary py-2.5 px-4 text-sm font-medium text-white transition-all hover:brightness-110 focus-visible:ring-3 focus-visible:ring-primary/35"
                >
                  My Requests
                </Link>
              </div>
            )}

            {/* Admin/Volunteer actions */}
            {["admin", "volunteer"].includes(session.user.role) && (
              <div>
                <button
                  className="flex-1 rounded-xl border border-primary py-2.5 px-4 text-sm font-medium text-primary transition-all hover:bg-primary/10 focus-visible:ring-3 focus-visible:ring-primary/35"
                  onClick={() => /* Update status */}
                >
                  Update Status
                </button>
              </div>
            )}

            {/* All users - Share */}
            <div>
              <button
                className="flex-1 rounded-xl bg-muted py-2.5 px-4 text-sm font-medium text-foreground/60 transition-all hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-primary/35"
                onClick={() => /* Share request */}
              >
                Share
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function reqUrgency(req: any) {
  if (!req) return "medium"
  if (req.urgency === "critical") return "critical"
  if (req.urgency === "high") return "high"
  if (req.urgency === "medium") return "medium"
  return "low"
}