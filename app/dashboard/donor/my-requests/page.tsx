"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useApiService } from "@/lib/api-services"
import { useAuth } from "@/lib/auth-context"
import { toast } from "sonner"
import { Calendar, Shield, TrendingUp, X, Clock } from "lucide-react"

export default function MyDonationRequestsPage() {
  const { data: session, isLoading } = useAuth()
  const { withLoading, error, loading } = useApiService()
  const [requests, setRequests] = useState([])
  const [filter, setFilter] = useState("all")

  if (!session?.user) {
    const router = useRouter()
    router.push("/sign-in?redirect=/dashboard/donor/my-requests")
    return null
  }

  useEffect(() => {
    withLoading(
      apiService.getDonationRequests({}).then((result) => {
        if (!result.error && result.data) {
          // Filter to only user's requests
          const userRequests = result.data.filter(
            (r: any) => r.donorId === session.user.id
          )
          setRequests(userRequests)
        }
      })
    )
  }, [session, withLoading])

  const filteredRequests = filter === "all"
    ? requests
    : requests.filter((r: any) => r.status === filter)

  const statusFilters = [
    { value: "all", label: "All", count: requests.length },
    { value: "pending", label: "Pending", count: requests.filter((r: any) => r.status === "pending").length },
    { value: "available", label: "Available", count: requests.filter((r: any) => r.status === "available").length },
    { value: "completed", label: "Completed", count: requests.filter((r: any) => r.status === "completed").length },
  ]

  if (isLoading || loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-primary"></div>
        <p className="mt-4 text-lg">Loading My Requests...</p>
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
        <p className="text-foreground">Please sign in to view your requests</p>
      </div>
    )
  }

  return (
    <section className="py-6 bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <header className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <Calendar className="size-5 text-primary" />
              <span className="text-xl font-semibold">My Requests</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-foreground/60">
                {session.user.name || "Donor"}
              </span>
            </div>
          </div>

          <p className="text-muted-foreground text-sm">
            Track your donation requests and their status
          </p>
        </header>

        <div className="mb-6">
          <div className="flex gap-2">
            {statusFilters.map((item) => (
              <button
                key={item.value}
                type="button"
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-sm font-medium transition-all",
                  filter === item.value
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground/70 hover:bg-muted hover:text-foreground",
                  "data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
                )}
                onClick={() => setFilter(item.value)}
              >
                {item.label} <span className="text-[0.7em]">{item.count}</span>
              </button>
            ))}
          </div>
        </div>

        {requests.length === 0 ? (
          <div className="p-8 bg-card rounded-2xl border border-border/50 backdrop-blur text-center">
            <div className="text-4xl mb-4">❤️</div>
            <h3 className="text-lg font-medium">No requests yet</h3>
            <p className="text-muted-foreground mb-4">
              Create your first donation request to help save lives.
            </p>
            <Link
              href="/dashboard/donor/create"
              className="inline-flex items-center gap-2 rounded-xl bg-primary py-2 px-4 text-sm font-medium text-white transition-all hover:brightness-110"
            >
              Create Request
              <ArrowRight className="size-3" />
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 max-h-96 overflow-y-auto">
            {filteredRequests.map((req: any) => (
              <div
                key={req.id}
                className={`p-4 rounded-xl bg-background border border-border/50 backdrop-blur transition-colors ${
                  req.status === "available"
                    ? "border-emerald-300/30 bg-emerald-300/5"
                    : req.status === "pending"
                      ? "border-primary/20 bg-primary/5"
                      : req.status === "completed"
                        ? "border-green-300/30 bg-green-300/5"
                        : "border-red-300/30 bg-red-300/5"
                }`}
              >
                <div className="flex items-center gap-3 mb-2">
                  <span className="grid size-6 place-items-center rounded-full bg-primary/10 text-primary">
                    {req.bloodType}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-foreground truncate">
                      {req.unitsRequested} unit(s) · {req.bloodType}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {req.hospital} · {req.urgency} urgency · {new Date(req.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>

                <div className="mt-2 pt-2 border-t">
                  <span className="text-xs font-medium uppercase tracking-wider ${
                    req.status === "available"
                      ? "text-emerald-500"
                      : req.status === "pending"
                        ? "text-primary"
                        : req.status === "completed"
                          ? "text-green-500"
                          : "text-red-500"
                  }">
                    {req.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-6 pt-6 border-t">
          <div className="flex items-center justify-between">
            <span className="text-sm text-foreground/70">
              Total requests: {requests.length}
            </span>
            <Link
              href="/dashboard/donor/create"
              className="text-primary text-sm hover:underline"
            >
              Create New
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}