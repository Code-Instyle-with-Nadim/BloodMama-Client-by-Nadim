"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useApiService } from "@/lib/api-services"
import { useAuth } from "@/lib/auth-context"
import { toast } from "sonner"
import { Users, Shield, UserPlus, UsersX, UsersCheck, Wrench } from "lucide-react"

export default function AdminUsersPage() {
  const { data: session, isLoading } = useAuth()
  const { withLoading, error, loading } = useApiService()
  const [users, setUsers] = useState([])
  const [filter, setFilter] = useState("all")
  const [search, setSearch] = useState("")

  if (!session?.user) {
    const router = useRouter()
    router.push("/sign-in")
    return null
  }

  // Verify admin role
  if (session.user.role !== "admin") {
    toast.error("Access denied. Admin role required.")
    const router = useRouter()
    router.push("/")
    return null
  }

  useEffect(() => {
    withLoading(
      apiService.getUsers({}).then((result) => {
        if (!result.error && result.data) {
          setUsers(result.data)
        }
      })
    )
  }, [session, withLoading])

  const filteredUsers = filter === "all"
    ? users
    : users.filter((u: any) => u.role === filter)

  const roleFilters = [
    { value: "all", label: "All", count: users.length },
    { value: "donor", label: "Donors", count: users.filter((u: any) => u.role === "donor").length },
    { value: "volunteer", label: "Volunteers", count: users.filter((u: any) => u.role === "volunteer").length },
    { value: "admin", label: "Admins", count: users.filter((u: any) => u.role === "admin").length },
  ]

  if (isLoading || loading) {
    return (
      <div className="min-h-[500px] flex items-center justify-center">
        <div className="animate-spin rounded-full h-24 w-24 border-b-2 border-primary"></div>
        <p className="mt-4 text-lg">Loading Users...</p>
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

  const searchUsers = users.filter((u: any) =>
    (u.name || "").toLowerCase().includes(search.toLowerCase()) ||
    (u.email || "").toLowerCase().includes(search.toLowerCase())
  )

  return (
    <section className="py-6 bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <header className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <Users className="size-5 text-primary" />
              <span className="text-xl font-semibold">Manage Users</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-foreground/60">
                {session.user.name || "Admin"}
              </span>
            </div>
          </div>
          <p className="text-muted-foreground text-sm">
            Review and update user accounts
          </p>
        </header>

        {/* Search and Filter */}
        <div className="mb-6 rounded-xl bg-card border border-border/50 backdrop-blur p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-1">Show</label>
              <div className="flex gap-1">
                {roleFilters.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={cn(
                      "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-all",
                      filter === item.value
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground/70 hover:bg-muted hover:text-foreground",
                      "data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
                    )}
                    onClick={() => setFilter(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground/75 mb-1">Search</label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-foreground/40 size-4" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name or email..."
                  className="pl-7 py-2 rounded-lg border bg-background text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/35"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Users Table */}
        <div className="overflow-x-auto rounded-xl bg-card border border-border/50 backdrop-blur">
          <table className="w-full min-w-max">
            <thead>
              <tr className="border-b border-border/50">
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Name</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Email</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Role</th>
                <th className="text-left text-xs font-medium text-foreground/60 px-6 py-3">Status</th>
                <th className="text-right text-xs font-medium text-foreground/60 px-6 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {searchUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-8 text-muted-foreground">
                    No users found
                  </td>
                </tr>
              ) : searchUsers.map((user: any) => (
                <tr key={user.id} className="border-b border-border/50 hover:bg-background">
                  <td className="px-6 py-4 font-medium">
                    {user.name || "Unnamed"}
                  </td>
                  <td className="px-6 py-4">
                    <a href={`mailto:${user.email}`} className="text-primary hover:underline text-sm">
                      {user.email}
                    </a>
                  </td>
                  <td className="px-6 py-4">
                    <span className={cn(
                      "px-2 py-1 rounded text-xs font-medium",
                      user.role === "donor"
                        ? "bg-primary/10 text-primary"
                        : user.role === "volunteer"
                          ? "bg-emerald-100 text-emerald-600"
                          : "bg-purple-100 text-purple-600"
                    )}>
                      {user.role}
                    </span>
                  </td>
                  <span className="px-6 py-4">
                    <span className={cn(
                      "px-2 py-1 rounded text-xs font-medium",
                      user.status === "active"
                        ? "bg-green-100 text-green-600"
                        : user.status === "blocked"
                          ? "bg-red-100 text-red-600"
                          : "bg-yellow-100 text-yellow-600"
                    )}>
                      {user.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex gap-2">
                      <button
                        className="text-primary text-sm hover:underline"
                        onClick={() => /* View details */}
                      >
                        Details
                      </button>
                      <button
                        className="text-emerald-600 text-sm hover:underline"
                        onClick={() => /* Block/Unblock */}
                      >
                        {user.status === "active"
                          ? "Block"
                          : "Unblock"}
                      </button>
                      <button
                        className="text-purple-600 text-sm hover:underline"
                        onClick={() => /* Promote */}
                      >
                        {user.role !== "admin"
                          ? "Promote to Admin"
                          : "Admin"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* No users state */}
        {users.length === 0 && !isLoading && !error && (
          <div className="p-8 bg-card rounded-2xl border border-border/50 backdrop-blur text-center">
            <div className="text-4xl mb-4">👥</div>
            <h3 className="text-lg font-medium">No users found</h3>
            <p className="text-muted-foreground">
              No users match your criteria.
            </p>
          </div>
        )}
      </div>
    </section>
  )
}