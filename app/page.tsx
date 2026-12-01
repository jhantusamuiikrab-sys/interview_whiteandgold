"use client";

import { useCallback, useEffect, useState } from "react";

type LeadStatus =
  | "new"
  | "contacted"
  | "qualified"
  | "closed_won"
  | "closed_lost";

type Lead = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  source: string;
  budget: number | null;
  looking_for: string | null;
  status: LeadStatus;
  created_at: string;
  updated_at: string;
  notes?: Note[];
};

type Note = {
  id: string;
  note: string;
  created_at: string;
};

type Pagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
};

const statuses: LeadStatus[] = [
  "new",
  "contacted",
  "qualified",
  "closed_won",
  "closed_lost",
];

const sources = ["website", "instagram", "facebook", "phone", "referral"];

const statusColors: Record<LeadStatus, string> = {
  new: "bg-blue-100 text-blue-700",
  contacted: "bg-yellow-100 text-yellow-700",
  qualified: "bg-purple-100 text-purple-700",
  closed_won: "bg-green-100 text-green-700",
  closed_lost: "bg-red-100 text-red-700",
};

export default function Home() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);

  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);

  const [note, setNote] = useState("");
  const [newStatus, setNewStatus] = useState<LeadStatus>("new");

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "10",
      });

      if (statusFilter) params.set("status", statusFilter);
      if (sourceFilter) params.set("source", sourceFilter);

      const response = await fetch(
        `/api/dashboard/leads?${params.toString()}`,
        { cache: "no-store" },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Failed to fetch leads");
      }

      setLeads(result.data);
      setPagination(result.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, sourceFilter]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  async function createLead(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const form = event.currentTarget;
    const formData = new FormData(form);

    const payload = {
      name: String(formData.get("name") || ""),
      phone: String(formData.get("phone") || ""),
      email: String(formData.get("email") || ""),
      source: String(formData.get("source") || "website"),
      budget: formData.get("budget")
        ? Number(formData.get("budget"))
        : undefined,
      looking_for: String(formData.get("looking_for") || ""),
    };

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/dashboard/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Could not create lead");
      }

      setMessage("Lead created successfully!");
      setShowCreateForm(false);
      setPage(1);
      setStatusFilter("");
      setSourceFilter("");
      form.reset();

      // Refresh the lead list
      await fetchLeads();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  async function openLead(id: string) {
    setError("");
    setMessage("");

    try {
      const response = await fetch(`/api/dashboard/leads/${id}`, {
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Could not fetch lead");
      }

      setSelectedLead(result.data);
      setNewStatus(result.data.status);
      setNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    }
  }

  async function updateLead(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedLead) return;

    if (!note.trim() && newStatus === selectedLead.status) {
      setError("Choose a new status or enter a note.");
      return;
    }

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const payload: {
        status?: LeadStatus;
        note?: string;
      } = {};

      if (newStatus !== selectedLead.status) {
        payload.status = newStatus;
      }

      if (note.trim()) {
        payload.note = note.trim();
      }

      const response = await fetch(`/api/dashboard/leads/${selectedLead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Could not update lead");
      }

      setMessage("Lead updated successfully!");
      setNote("");

      await openLead(selectedLead.id);
      await fetchLeads();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  async function deleteLead(lead: Lead) {
    const confirmed = window.confirm(
      `Are you sure you want to delete ${lead.name}?`,
    );

    if (!confirmed) return;

    setError("");
    setMessage("");

    try {
      const response = await fetch(`/api/dashboard/leads/${lead.id}`, {
        method: "DELETE",
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Could not delete lead");
      }

      setMessage("Lead deleted successfully!");
      setSelectedLead(null);
      await fetchLeads();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    }
  }

  const formatDate = (date: string) => new Date(date).toLocaleDateString();

  const formatStatus = (status: string) => status.replace("_", " ");

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Header */}
        <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-indigo-600">
              Lead Management
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">
              Leads Dashboard
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              Manage your real estate leads in one place.
            </p>
          </div>

          <button
            onClick={() => {
              setError("");
              setMessage("");
              setShowCreateForm(true);
            }}
            className="rounded-xl bg-indigo-600 px-5 py-3 font-semibold text-white shadow-sm transition hover:bg-indigo-700 cursor-pointer"
          >
            {" "}
            <span>👆</span>+ Create Lead
          </button>
        </header>

        {/* Alerts */}
        {error && (
          <div className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {message && (
          <div className="mb-5 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700">
            {message}
          </div>
        )}

        {/* Summary cards */}
        <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">Total matching leads</p>
            <p className="mt-2 text-3xl font-bold">{pagination?.total ?? 0}</p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">Current page</p>
            <p className="mt-2 text-3xl font-bold">
              {pagination?.page ?? page}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">Pages</p>
            <p className="mt-2 text-3xl font-bold">
              {pagination?.totalPages ?? 0}
            </p>
          </div>
        </section>

        {/* Filters */}
        <section className="mb-5 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row">
          <select
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-indigo-500"
          >
            <option value="">All statuses</option>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {formatStatus(status)}
              </option>
            ))}
          </select>

          <select
            value={sourceFilter}
            onChange={(event) => {
              setSourceFilter(event.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-indigo-500"
          >
            <option value="">All sources</option>
            {sources.map((source) => (
              <option key={source} value={source}>
                {source}
              </option>
            ))}
          </select>

          <button
            onClick={() => {
              setStatusFilter("");
              setSourceFilter("");
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium hover:bg-slate-50"
          >
            Clear filters
          </button>

          <button
            onClick={fetchLeads}
            className="rounded-lg bg-slate-900 px-4 py-3 text-sm font-medium text-white hover:bg-slate-700 sm:ml-auto cursor-pointer"
          >
            Refresh
          </button>
        </section>

        {/* Leads table */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-semibold">All Leads</h2>
          </div>

          {loading ? (
            <div className="p-12 text-center text-slate-500">
              Loading leads...
            </div>
          ) : leads.length === 0 ? (
            <div className="p-12 text-center">
              <p className="font-semibold">No leads found</p>
              <p className="mt-1 text-sm text-slate-500">
                Create a lead or change your filters.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-4">Name</th>
                    <th className="px-5 py-4">Phone</th>
                    <th className="px-5 py-4">Source</th>
                    <th className="px-5 py-4">Status</th>
                    <th className="px-5 py-4">Created</th>
                    <th className="px-5 py-4">Action</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {leads.map((lead) => (
                    <tr key={lead.id} className="hover:bg-slate-50">
                      <td className="px-5 py-4">
                        <p className="font-semibold">{lead.name}</p>
                        <p className="text-xs text-slate-500">
                          {lead.email || "No email"}
                        </p>
                      </td>

                      <td className="whitespace-nowrap px-5 py-4">
                        {lead.phone}
                      </td>

                      <td className="px-5 py-4 capitalize">{lead.source}</td>

                      <td className="px-5 py-4">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${statusColors[lead.status]}`}
                        >
                          {formatStatus(lead.status)}
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-5 py-4 text-slate-500">
                        {formatDate(lead.created_at)}
                      </td>

                      <td className="whitespace-nowrap px-5 py-4">
                        <div className="flex items-center gap-3">
                          <button
                            onClick={() => openLead(lead.id)}
                            className="inline-flex items-center gap-1.5 font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                            title="View details"
                          >
                            <svg
                              xmlns="http://w3.org"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={2}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="w-4 h-4"
                            >
                              <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                            <span>View</span>
                          </button>

                          <button
                            onClick={() => deleteLead(lead)}
                            className="rounded-lg p-2 text-red-600 transition hover:bg-red-50 cursor-pointer"
                            title="Delete lead"
                            aria-label={`Delete ${lead.name}`}
                          >
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              width="19"
                              height="19"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M3 6h18" />
                              <path d="M8 6V4h8v2" />
                              <path d="M19 6l-1 14H6L5 6" />
                              <path d="M10 11v5" />
                              <path d="M14 11v5" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          <div className="flex flex-col gap-3 border-t border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-500">
              Page {pagination?.page ?? 1} of {pagination?.totalPages ?? 0}
            </p>

            <div className="flex gap-2">
              <button
                disabled={!pagination?.hasPreviousPage || loading}
                onClick={() => setPage((p) => p - 1)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>

              <button
                disabled={!pagination?.hasNextPage || loading}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Create Lead Modal */}
      {showCreateForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <div className="my-8 w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold">Create New Lead</h2>
                <p className="text-sm text-slate-500">
                  Enter the customer's information.
                </p>
              </div>

              <button
                onClick={() => setShowCreateForm(false)}
                className="text-xl text-slate-500 hover:text-slate-900"
                aria-label="Close form"
              >
                ×
              </button>
            </div>

            <form onSubmit={createLead} className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium">Name *</label>
                <input
                  name="name"
                  required
                  minLength={2}
                  maxLength={100}
                  placeholder="John Smith"
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium">
                  Phone *
                </label>
                <input
                  name="phone"
                  required
                  placeholder="416-555-1234"
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium">Email</label>
                <input
                  name="email"
                  type="email"
                  placeholder="john@example.com"
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium">
                    Source *
                  </label>
                  <select
                    name="source"
                    required
                    defaultValue="website"
                    className="w-full rounded-lg border border-slate-300 px-4 py-3"
                  >
                    {sources.map((source) => (
                      <option key={source} value={source}>
                        {source}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium">
                    Budget (CAD)
                  </label>
                  <input
                    name="budget"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="500000"
                    className="w-full rounded-lg border border-slate-300 px-4 py-3"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium">
                  Looking For
                </label>

                <select
                  name="looking_for"
                  defaultValue=""
                  className="w-full rounded-lg border border-slate-300 px-4 py-3"
                >
                  <option value="" disabled>
                    Select property type
                  </option>
                  <option value="Apartment">Apartment</option>
                  <option value="Condominium">Condominium</option>
                  <option value="Detached House">Detached House</option>
                  <option value="Semi-Detached House">
                    Semi-Detached House
                  </option>
                  <option value="Townhouse">Townhouse</option>
                  <option value="Bungalow">Bungalow</option>
                  <option value="Land">Land</option>
                  <option value="Commercial Property">
                    Commercial Property
                  </option>
                  <option value="Investment Property">
                    Investment Property
                  </option>
                </select>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="rounded-lg border border-slate-300 px-5 py-3 text-sm font-semibold"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer"
                >
                  {saving ? "Creating..." : "Create Lead"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lead Details Modal */}
      {selectedLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <div className="my-8 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-6 flex items-start justify-between">
              <div>
                <h2 className="text-xl font-bold">{selectedLead.name}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Lead ID: {selectedLead.id}
                </p>
              </div>

              <button
                onClick={() => setSelectedLead(null)}
                className="text-xl text-slate-500 hover:text-slate-900"
                aria-label="Close details"
              >
                ×
              </button>
            </div>

            <div className="mb-6 grid grid-cols-1 gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs text-slate-500">Phone</p>
                <p className="font-medium">{selectedLead.phone}</p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Email</p>
                <p className="font-medium">
                  {selectedLead.email || "Not provided"}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Source</p>
                <p className="font-medium capitalize">{selectedLead.source}</p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Budget</p>
                <p className="font-medium">
                  {selectedLead.budget !== null
                    ? `CAD $${Number(selectedLead.budget).toLocaleString()}`
                    : "Not provided"}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Looking For</p>
                <p className="font-medium">
                  {selectedLead.looking_for || "Not provided"}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Created</p>
                <p className="font-medium">
                  {formatDate(selectedLead.created_at)}
                </p>
              </div>
            </div>

            {/* Update status and add note */}
            <form onSubmit={updateLead} className="space-y-4">
              <h3 className="font-semibold">Update Lead</h3>

              <div>
                <label className="mb-1 block text-sm font-medium">
                  Lead Status
                </label>

                <select
                  value={newStatus}
                  onChange={(event) =>
                    setNewStatus(event.target.value as LeadStatus)
                  }
                  className="w-full rounded-lg border border-slate-300 px-4 py-3"
                >
                  {statuses.map((status) => (
                    <option
                      key={status}
                      value={status}
                      disabled={
                        status !== selectedLead.status &&
                        !(
                          {
                            new: ["contacted", "qualified", "closed_lost"],
                            contacted: [
                              "qualified",
                              "closed_won",
                              "closed_lost",
                            ],
                            qualified: ["closed_won", "closed_lost"],
                            closed_won: [],
                            closed_lost: [],
                          }[selectedLead.status] as string[]
                        ).includes(status)
                      }
                    >
                      {formatStatus(status)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium">
                  Add Note
                </label>

                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  rows={3}
                  maxLength={2000}
                  placeholder="Write a note about this lead..."
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-indigo-500"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-lg bg-indigo-600 px-5 py-3 font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </form>

            {/* Notes history */}
            <div className="mt-7">
              <h3 className="mb-3 font-semibold">
                Notes History ({selectedLead.notes?.length ?? 0})
              </h3>

              {!selectedLead.notes?.length ? (
                <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
                  No notes added yet.
                </p>
              ) : (
                <div className="max-h-52 space-y-3 overflow-y-auto">
                  {selectedLead.notes.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg border border-slate-200 p-4"
                    >
                      <p className="text-sm">{item.note}</p>
                      <p className="mt-2 text-xs text-slate-500">
                        {new Date(item.created_at).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
