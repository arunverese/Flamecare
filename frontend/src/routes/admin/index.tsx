import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Download,
  LogOut,
  MessageSquarePlus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
  XCircle,
} from "lucide-react";
import { useAuth, type Profile } from "@/lib/auth-context";
import { supabase } from "@/lib/supabase";
import { buildWhatsAppLink } from "@/lib/gas-pipeline-validation";
import type { Database, RequestStatus, UserRole } from "@/types/database.types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/admin/")({
  head: () => ({
    meta: [
      { title: "Admin Dashboard — FlameCare" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminDashboardPage,
});

type InstallationRequestRow =
  Database["public"]["Tables"]["installation_requests"]["Row"] & {
    customer?: Pick<Profile, "id" | "full_name" | "email" | "phone"> | null;
  };

const REQUEST_STATUSES: RequestStatus[] = [
  "received",
  "under_review",
  "contacted",
  "site_visit_scheduled",
  "in_progress",
  "completed",
  "closed",
];

function formatLabel(value: string) {
  return value.replace(/_/g, " ");
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function AdminDashboardPage() {
  const { isConfigured, isLoading, user, profile, isAdmin, signOut, refreshProfile } =
    useAuth();
  const queryClient = useQueryClient();

  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | UserRole>("all");
  const [requestSearch, setRequestSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | RequestStatus>("all");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("requests");
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [noteDialogRequest, setNoteDialogRequest] =
    useState<InstallationRequestRow | null>(null);
  const [noteText, setNoteText] = useState("");
  const [noteIsInternal, setNoteIsInternal] = useState(true);

  const profilesQuery = useQuery({
    queryKey: ["admin", "profiles"],
    enabled: Boolean(supabase && isAdmin),
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const requestsQuery = useQuery({
    queryKey: ["admin", "installation_requests"],
    enabled: Boolean(supabase && isAdmin),
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("installation_requests")
        .select("*, customer:profiles(id, full_name, email, phone)")
        .is("archived_at", null)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as InstallationRequestRow[];
    },
  });

  const setRoleMutation = useMutation({
    mutationFn: async ({
      targetUserId,
      newRole,
    }: {
      targetUserId: string;
      newRole: UserRole;
    }) => {
      if (!supabase) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("admin_set_user_role", {
        target_user_id: targetUserId,
        new_role: newRole,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (updated) => {
      setActionFeedback({
        type: "success",
        text: `Updated ${updated.full_name ?? updated.email ?? "user"} role to ${updated.role}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ["admin", "profiles"] });
    },
    onError: (err) => {
      setActionFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to update user role.",
      });
    },
  });

  const updateRequestStatusMutation = useMutation({
    mutationFn: async ({
      requestId,
      status,
      approvalNote,
    }: {
      requestId: string;
      status: RequestStatus;
      approvalNote?: string;
    }) => {
      if (!supabase) throw new Error("Supabase is not configured.");
      const { error } = await supabase
        .from("installation_requests")
        .update({ status })
        .eq("id", requestId);
      if (error) throw error;

      if (approvalNote) {
        await supabase.rpc("admin_add_request_note", {
          p_request_id: requestId,
          p_note: approvalNote,
          p_is_internal: false,
        });
      }
    },
    onSuccess: (_data, vars) => {
      setActionFeedback({
        type: "success",
        text:
          vars.status === "site_visit_scheduled"
            ? "Request approved and scheduled for site visit."
            : vars.status === "closed"
              ? "Request marked as unapproved / closed."
              : `Request status updated to ${formatLabel(vars.status)}.`,
      });
      void queryClient.invalidateQueries({
        queryKey: ["admin", "installation_requests"],
      });
    },
    onError: (err) => {
      setActionFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to update request status.",
      });
    },
  });

  const addNoteMutation = useMutation({
    mutationFn: async ({
      requestId,
      note,
      isInternal,
    }: {
      requestId: string;
      note: string;
      isInternal: boolean;
    }) => {
      if (!supabase) throw new Error("Supabase is not configured.");
      const { error } = await supabase.rpc("admin_add_request_note", {
        p_request_id: requestId,
        p_note: note,
        p_is_internal: isInternal,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setActionFeedback({ type: "success", text: "Note added to request activity." });
      setNoteDialogRequest(null);
      setNoteText("");
    },
    onError: (err) => {
      setActionFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to add note.",
      });
    },
  });

  const handleExportCustomer = async (customer: Profile) => {
    if (!supabase) return;
    setActionFeedback(null);
    const { data, error } = await supabase.rpc("admin_export_customer_data", {
      p_customer_id: customer.id,
    });
    if (error) {
      setActionFeedback({ type: "error", text: error.message });
      return;
    }

    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `customer-${customer.id.slice(0, 8)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setActionFeedback({
      type: "success",
      text: `Exported data bundle for ${customer.full_name ?? customer.email ?? "customer"}.`,
    });
  };

  const profiles = profilesQuery.data ?? [];
  const requests = requestsQuery.data ?? [];

  const filteredProfiles = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return profiles.filter((p) => {
      if (roleFilter !== "all" && p.role !== roleFilter) return false;
      if (!q) return true;
      return (
        (p.full_name ?? "").toLowerCase().includes(q) ||
        (p.email ?? "").toLowerCase().includes(q) ||
        (p.phone ?? "").toLowerCase().includes(q)
      );
    });
  }, [profiles, userSearch, roleFilter]);

  const filteredRequests = useMemo(() => {
    const q = requestSearch.trim().toLowerCase();
    return requests.filter((r) => {
      if (selectedCustomerId && r.customer_id !== selectedCustomerId) return false;
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.reference_number.toLowerCase().includes(q) ||
        r.locality.toLowerCase().includes(q) ||
        r.address.toLowerCase().includes(q) ||
        (r.property_name ?? "").toLowerCase().includes(q) ||
        (r.customer?.full_name ?? "").toLowerCase().includes(q) ||
        (r.customer?.email ?? "").toLowerCase().includes(q)
      );
    });
  }, [requests, requestSearch, statusFilter, selectedCustomerId]);

  const stats = useMemo(() => {
    const totalUsers = profiles.length;
    const pendingRequests = requests.filter(
      (r) => r.status === "received" || r.status === "under_review"
    ).length;
    const totalRequests = requests.length;
    const approvedRequests = requests.filter(
      (r) =>
        r.status === "site_visit_scheduled" ||
        r.status === "in_progress" ||
        r.status === "completed"
    ).length;
    return { totalUsers, pendingRequests, totalRequests, approvedRequests };
  }, [profiles, requests]);

  if (!isConfigured) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4">
        <Card className="max-w-lg w-full">
          <CardHeader>
            <CardTitle>FlameCare Admin Setup Required</CardTitle>
            <CardDescription>
              Connect your Supabase project to enable Admin Sign-In and request management.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-muted-foreground">
            <p>
              Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to{" "}
              <code>.env.local</code>.
            </p>
            <Button asChild variant="outline">
              <Link to="/">
                <ArrowLeft size={16} className="mr-2" /> Back to FlameCare
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4">
        <p className="text-sm text-muted-foreground">Loading FlameCare admin session...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center px-4">
        <Card className="max-w-md w-full border-zinc-800 bg-zinc-900 text-zinc-100">
          <CardHeader>
            <CardTitle>Admin Sign-In Required</CardTitle>
            <CardDescription className="text-zinc-400">
              Sign in through the FlameCare Admin Portal to review and approve pipeline
              requests.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Button
              asChild
              className="bg-amber-500 text-zinc-950 font-semibold hover:bg-amber-400"
            >
              <Link to="/admin/login">Go to Admin Login</Link>
            </Button>
            <Button
              asChild
              variant="outline"
              className="border-zinc-700 bg-transparent text-zinc-200 hover:bg-zinc-800"
            >
              <Link to="/">Back to FlameCare</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4">
        <Card className="max-w-md w-full">
          <CardHeader>
            <div className="flex items-center gap-2 text-destructive mb-1">
              <ShieldAlert size={20} />
              <CardTitle>Admin Access Required</CardTitle>
            </div>
            <CardDescription>
              Your account ({profile?.email ?? user.email}) currently has the{" "}
              <strong>{profile?.role ?? "user"}</strong> role.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Run this in <strong>Supabase SQL Editor</strong> to grant admin role to{" "}
              <code>{profile?.email ?? user.email}</code>, then click{" "}
              <strong>Refresh Role</strong>:
            </p>
            <pre className="rounded-lg border border-border bg-muted p-3 text-xs overflow-x-auto">
              {`update public.profiles set role = 'admin' where lower(email) = 'flamecaresupport@gmail.com';`}
            </pre>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void refreshProfile()} className="flex-1">
                <RefreshCw size={15} className="mr-2" /> Refresh Role
              </Button>
              <Button asChild variant="outline">
                <Link to="/">Back to Home</Link>
              </Button>
              <Button variant="ghost" onClick={() => void signOut()}>
                <LogOut size={16} className="mr-2" /> Sign out
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-4">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft size={16} />
              FlameCare
            </Link>
            <span className="text-border">/</span>
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} className="text-amber-600" />
              <h1 className="text-base font-semibold">FlameCare Admin Dashboard</h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {profile?.full_name ?? user.email}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void profilesQuery.refetch();
                void requestsQuery.refetch();
              }}
            >
              <RefreshCw size={14} className="mr-1.5" />
              Refresh
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void signOut()}>
              <LogOut size={14} className="mr-1.5" />
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        {actionFeedback && (
          <div
            role="status"
            className={`rounded-lg border px-4 py-3 text-sm ${
              actionFeedback.type === "error"
                ? "border-destructive/30 bg-destructive/10 text-destructive"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
            }`}
          >
            {actionFeedback.text}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Pending Approval</CardDescription>
              <CardTitle className="text-3xl">{stats.pendingRequests}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Approved / Active</CardDescription>
              <CardTitle className="text-3xl">{stats.approvedRequests}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Total Requests</CardDescription>
              <CardTitle className="text-3xl">{stats.totalRequests}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Registered Users</CardDescription>
              <CardTitle className="text-3xl">{stats.totalUsers}</CardTitle>
            </CardHeader>
          </Card>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList>
            <TabsTrigger value="requests" className="gap-2">
              <ClipboardList size={15} />
              Pipeline Requests ({requests.length})
            </TabsTrigger>
            <TabsTrigger value="users" className="gap-2">
              <Users size={15} />
              Users ({profiles.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="requests">
            <Card>
              <CardHeader>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Pipeline Requests</CardTitle>
                    <CardDescription>
                      Review customer name, area, and address, approve requests for site
                      visits, and update progress.
                      {selectedCustomerId && (
                        <button
                          type="button"
                          onClick={() => setSelectedCustomerId(null)}
                          className="ml-2 text-primary underline"
                        >
                          Clear customer filter
                        </button>
                      )}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-60">
                      <Search
                        size={15}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        placeholder="Search ref, area, address..."
                        value={requestSearch}
                        onChange={(e) => setRequestSearch(e.target.value)}
                        className="pl-9"
                      />
                    </div>
                    <select
                      aria-label="Filter by status"
                      value={statusFilter}
                      onChange={(e) =>
                        setStatusFilter(e.target.value as "all" | RequestStatus)
                      }
                      className="h-9 rounded-md border border-input bg-background px-3 text-sm capitalize"
                    >
                      <option value="all">All statuses</option>
                      {REQUEST_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {formatLabel(s)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {requestsQuery.isLoading ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    Loading requests...
                  </p>
                ) : filteredRequests.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No matching pipeline requests.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Reference</TableHead>
                        <TableHead>Customer</TableHead>
                        <TableHead>Area &amp; Address</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Handle / Approve</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredRequests.map((req) => {
                        const canApprove =
                          req.status === "received" ||
                          req.status === "under_review" ||
                          req.status === "contacted";
                        return (
                          <TableRow key={req.id}>
                            <TableCell>
                              <div className="font-mono text-xs font-medium">
                                {req.reference_number}
                              </div>
                              <div className="text-xs text-muted-foreground capitalize">
                                {formatLabel(req.request_type)} ·{" "}
                                {formatDate(req.submitted_at)}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="font-medium">
                                {req.customer?.full_name ?? "Customer"}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {req.customer?.phone ?? req.customer?.email ?? "—"}
                              </div>
                            </TableCell>
                            <TableCell className="max-w-xs">
                              <div className="font-medium">
                                {req.locality}, {req.city}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {req.address}
                              </div>
                            </TableCell>
                            <TableCell>
                              <select
                                aria-label={`Status for ${req.reference_number}`}
                                value={req.status}
                                disabled={updateRequestStatusMutation.isPending}
                                onChange={(e) =>
                                  updateRequestStatusMutation.mutate({
                                    requestId: req.id,
                                    status: e.target.value as RequestStatus,
                                  })
                                }
                                className="h-8 rounded-md border border-input bg-background px-2 text-xs capitalize"
                              >
                                {REQUEST_STATUSES.map((s) => (
                                  <option key={s} value={s}>
                                    {formatLabel(s)}
                                  </option>
                                ))}
                              </select>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-2">
                                {canApprove && (
                                  <Button
                                    size="sm"
                                    className="bg-emerald-600 text-white hover:bg-emerald-500"
                                    disabled={updateRequestStatusMutation.isPending}
                                    onClick={() =>
                                      updateRequestStatusMutation.mutate({
                                        requestId: req.id,
                                        status: "site_visit_scheduled",
                                        approvalNote:
                                          "Request approved by FlameCare admin for site visit.",
                                      })
                                    }
                                  >
                                    <CheckCircle2 size={14} className="mr-1.5" />
                                    Approve
                                  </Button>
                                )}
                                {req.status !== "closed" && (
                                  <Button
                                    size="sm"
                                    variant="destructive"
                                    disabled={updateRequestStatusMutation.isPending}
                                    onClick={() =>
                                      updateRequestStatusMutation.mutate({
                                        requestId: req.id,
                                        status: "closed",
                                        approvalNote:
                                          "Request marked unapproved / closed by FlameCare admin.",
                                      })
                                    }
                                  >
                                    <XCircle size={14} className="mr-1.5" />
                                    Unapprove
                                  </Button>
                                )}
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setNoteDialogRequest(req);
                                    setNoteText("");
                                    setNoteIsInternal(true);
                                  }}
                                >
                                  <MessageSquarePlus size={14} className="mr-1.5" />
                                  Note
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="users">
            <Card>
              <CardHeader>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>User Directory</CardTitle>
                    <CardDescription>
                      Manage Google-authenticated users, promote or demote admins, and
                      inspect customer requests.
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-60">
                      <Search
                        size={15}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        placeholder="Search name, email, phone..."
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        className="pl-9"
                      />
                    </div>
                    <select
                      aria-label="Filter by role"
                      value={roleFilter}
                      onChange={(e) => setRoleFilter(e.target.value as "all" | UserRole)}
                      className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="all">All roles</option>
                      <option value="user">Users</option>
                      <option value="admin">Admins</option>
                    </select>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {profilesQuery.isLoading ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    Loading users...
                  </p>
                ) : profilesQuery.isError ? (
                  <p className="py-8 text-center text-sm text-destructive">
                    {(profilesQuery.error as Error).message}
                  </p>
                ) : filteredProfiles.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No matching users found.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>User</TableHead>
                        <TableHead>Contact</TableHead>
                        <TableHead>Role</TableHead>
                        <TableHead>Joined</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredProfiles.map((p) => {
                        const isSelf = p.id === user.id;
                        const nextRole: UserRole = p.role === "admin" ? "user" : "admin";
                        return (
                          <TableRow key={p.id}>
                            <TableCell>
                              <div className="flex items-center gap-3">
                                {p.avatar_url ? (
                                  <img
                                    src={p.avatar_url}
                                    alt={p.full_name ?? "Avatar"}
                                    className="h-8 w-8 rounded-full object-cover"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-xs font-medium">
                                    {(p.full_name ?? p.email ?? "U")
                                      .slice(0, 1)
                                      .toUpperCase()}
                                  </div>
                                )}
                                <div>
                                  <div className="font-medium">
                                    {p.full_name ?? "Unnamed User"}
                                    {isSelf && (
                                      <span className="ml-2 text-xs text-muted-foreground">
                                        (You)
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-muted-foreground">
                                    {p.email ?? "No email"}
                                  </div>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="text-sm">{p.phone ?? "—"}</div>
                              {p.phone && (
                                <a
                                  href={buildWhatsAppLink(p.phone)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-xs text-primary hover:underline"
                                >
                                  WhatsApp
                                </a>
                              )}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={p.role === "admin" ? "default" : "secondary"}
                                className="capitalize"
                              >
                                {p.role}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {formatDate(p.created_at)}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setSelectedCustomerId(p.id);
                                    setActiveTab("requests");
                                  }}
                                >
                                  Requests
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  title="Export customer JSON"
                                  onClick={() => void handleExportCustomer(p)}
                                >
                                  <Download size={14} />
                                </Button>
                                <Button
                                  variant={p.role === "admin" ? "ghost" : "secondary"}
                                  size="sm"
                                  disabled={isSelf || setRoleMutation.isPending}
                                  onClick={() =>
                                    setRoleMutation.mutate({
                                      targetUserId: p.id,
                                      newRole: nextRole,
                                    })
                                  }
                                >
                                  <UserCog size={14} className="mr-1.5" />
                                  {p.role === "admin" ? "Make User" : "Make Admin"}
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>

      <Dialog
        open={Boolean(noteDialogRequest)}
        onOpenChange={(open) => {
          if (!open) setNoteDialogRequest(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Add Note — {noteDialogRequest?.reference_number}
            </DialogTitle>
            <DialogDescription>
              Record an internal admin note or a customer-visible update on this request.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <textarea
              rows={4}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Write your note..."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={noteIsInternal}
                onChange={(e) => setNoteIsInternal(e.target.checked)}
              />
              Internal note only (hidden from customer)
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNoteDialogRequest(null)}>
              Cancel
            </Button>
            <Button
              disabled={!noteText.trim() || addNoteMutation.isPending}
              onClick={() => {
                if (!noteDialogRequest) return;
                addNoteMutation.mutate({
                  requestId: noteDialogRequest.id,
                  note: noteText.trim(),
                  isInternal: noteIsInternal,
                });
              }}
            >
              Save Note
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
