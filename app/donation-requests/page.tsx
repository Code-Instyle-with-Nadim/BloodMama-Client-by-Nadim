"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useApiService } from "@/lib/api-services"
import { useAuth } from "@/lib/auth-context"
import { toast } from "sonner"
import { Calendar, Heart, Leaf, Shield, TrendingUp } from "lucide-react"

export default function PublicDonationRequestsPage() {
  const { data: session, isLoading } = useAuth()
  const { withLoading, error, loading } = useApiService()
  const [requests, setRequests] = useState([])
  const [filter, setFilter] = useState("available")

  useEffect(() => {
    withLoading(
      apiService.getDonationRequests({ status: "available" }).then((result) => {
        if (!result.error && result.data) {
          setRequests(result.data)
        }
      })
    )
  }, [session, withLoading])

  const availableRequests = filter === "all"
    ? requests
    : requests.filter((r: any) => r.status === filter)

  const statusFilters = [
    { value: "all", label: "All", count: requests.length },
    { value: "available", label: "Available Now", count: requests.filter((r: any) => r.status === "available").length },
    { value: "scheduled", label: "Scheduled", count: requests.filter((r: any) => r.status === "scheduled").length },
  ]

  if (isLoading || loading) {
    return (
      <div className="min-h-[400px] flex items-center justify-center">
        <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-primary"></div>
        <p className="mt-4 text-lg">Loading Donation Requests...</p>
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
        <p className="text-foreground">Please sign in to view requests</p>
      </div>
    )
  }

  return (
    <section className="py-6 bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <header className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <Heart className="size-5 text-primary" />
              <span className="text-xl font-semibold">Donation Requests</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-foreground/60">
                {session.user.name || "Donor"}
              </span>
            </div>
          </div>
          <p className="text-muted-foreground text-sm">
            Find available blood donations
          </p>
        </header>

        {/* Filter */}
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

        {/* Requests */}
        <div className="overflow-x-auto rounded-xl bg-card border border-border/50 backdrop-blur">
          <table className="w-full min-w-max">
            <thead>
              <tr className="border-b border-border/50">
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Blood Type</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Units</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Hospital</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Urgency</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Distance</th>
                <th className="text-right text-xs font-medium text-foreground/60 px-6 py-3">Details</th>
              </tr>
            </thead>
            <tbody>
              {availableRequests.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-muted-foreground">
                    No available requests found.
                    <br />
                    <Link href="/donate" className="text-primary hover:underline">
                      Create a request
                    </Link>
                  </td>
                </tr>
              ) : availableRequests.map((req: any) => (
                <tr key={req.id} className="border-b border-border/50 hover:bg-background">
                  <td className="px-6 py-4">
                    <span className="px-2 py-1 rounded text-xs font-medium bg-primary/10 text-primary">
                      {req.bloodType}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    {req.unitsRequested} unit(s)
                  </td>
                  <td className="px-6 py-4">
                    {req.hospital}
                  </td>
                  <td className="px-6 py-4">
                    <span className={cn(
                      "px-2 py-1 rounded text-xs font-medium",
                      req.urgency === "critical"
                        ? "bg-red-100 text-red-600"
                        : req.urgency === "high"
                          ? "bg-orange-100 text-orange-600"
                          : req.urgency === "medium"
                            ? "bg-amber-100 text-amber-600"
                            : "bg-green-100 text-green-600"
                    )}>
                      {req.urgency}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    {/* Simple distance simulation */}
                    <span className="text-sm text-muted-foreground">
                      ~2.4 km away
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <Link
                      href={`/donation-request/${req.id}`}
                      className="text-primary text-sm hover underline"
                    >
                      View Details
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* No requests state */}
        {availableRequests.length === 0 && !isLoading && !error && (
          <div className="p-8 bg-card rounded-2xl border border-border/50 backdrop-blur text-center">
            <div className="text-4xl mb-4">❤️</div>
            <h3 className="text-lg font-medium">No available requests</h3>
            <p className="text-muted-foreground">
              No blood donations are currently available in your area.
              <br />
              Check back later or <Link href="/donate" className="text-primary hover:underline">
                create a new request
              </Link>.
            </p>
          </div>
        )}
      </div>
    </section>
  )
}