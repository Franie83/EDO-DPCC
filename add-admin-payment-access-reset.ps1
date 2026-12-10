$ErrorActionPreference = "Stop"

$root = (Get-Location).Path
$files = @(
  "server\db.ts",
  "server.ts",
  "src\pages\Admin.tsx"
)
foreach ($file in $files) {
  if (-not (Test-Path (Join-Path $root $file))) {
    throw "Required file not found: $file. Run this script from the project root."
  }
}

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backup = Join-Path $root "_payment-access-reset-backup\$stamp"
New-Item -ItemType Directory -Path $backup -Force | Out-Null
foreach ($file in $files) {
  $destination = Join-Path $backup $file
  New-Item -ItemType Directory -Path (Split-Path $destination -Parent) -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $root $file) -Destination $destination
}

function Replace-Once {
  param(
    [string]$Path,
    [string]$Old,
    [string]$New,
    [string]$Description
  )
  $full = Join-Path $root $Path
  $content = [System.IO.File]::ReadAllText($full)
  $count = ([regex]::Matches($content, [regex]::Escape($Old))).Count
  if ($count -ne 1) {
    throw "Expected exactly one match for '$Description' in $Path; found $count. No further edits will be attempted. Backup: $backup"
  }
  $content = $content.Replace($Old, $New)
  [System.IO.File]::WriteAllText($full, $content, [System.Text.UTF8Encoding]::new($false))
}

# 1. Persistent revocation table. Payment rows and receipts remain untouched.
Replace-Once "server\db.ts" @'
    CREATE TABLE IF NOT EXISTS audit_logs (
'@ @'
    CREATE TABLE IF NOT EXISTS org_payment_access_revocations (
      org_id INTEGER PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
      revoked_by INTEGER,
      reason TEXT NOT NULL,
      revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
'@ "payment access revocation table"

# 2. Make the central paid-access helper respect the active revocation.
Replace-Once "server.ts" @'
function orgHasPaidAccess(orgId: number | null): boolean {
  if (!orgId) return false;
  const row = db.prepare("SELECT id FROM payments WHERE org_id = ? AND status = 'success' LIMIT 1").get(orgId);
  return Boolean(row);
}
'@ @'
function orgHasPaidAccess(orgId: number | null): boolean {
  if (!orgId) return false;
  const revoked = db.prepare("SELECT org_id FROM org_payment_access_revocations WHERE org_id = ?").get(orgId);
  if (revoked) return false;
  const row = db.prepare("SELECT id FROM payments WHERE org_id = ? AND status = 'success' LIMIT 1").get(orgId);
  return Boolean(row);
}
'@ "central payment access helper"

# 3. Include paid-access state in the organisation list returned to Admin.
Replace-Once "server.ts" @'
      `SELECT o.*, (SELECT COUNT(*) FROM policies p WHERE p.org_id = o.id) as policy_count,
              (SELECT MAX(overall_score) FROM assessments a WHERE a.org_id = o.id) as latest_score
       FROM organisations o ORDER BY o.created_at DESC`
'@ @'
      `SELECT o.*,
              (SELECT COUNT(*) FROM policies p WHERE p.org_id = o.id) as policy_count,
              (SELECT MAX(overall_score) FROM assessments a WHERE a.org_id = o.id) as latest_score,
              CASE
                WHEN EXISTS (SELECT 1 FROM payments p WHERE p.org_id = o.id AND p.status = 'success')
                 AND NOT EXISTS (SELECT 1 FROM org_payment_access_revocations r WHERE r.org_id = o.id)
                THEN 1 ELSE 0
              END as has_paid_access
       FROM organisations o ORDER BY o.created_at DESC`
'@ "organisation paid-access status query"

# 4. Add a super-admin-only reset endpoint next to the existing organisation administration routes.
Replace-Once "server.ts" @'
app.get("/api/admin/source-docs", requireAdmin, (_req, res) => {
'@ @'
app.post("/api/admin/orgs/:id/reset-payment-access", requireAdmin, (req: AuthedRequest, res) => {
  const orgId = Number(req.params.id);
  if (!Number.isSafeInteger(orgId) || orgId <= 0) {
    res.status(400).json({ error: "A valid organisation ID is required." });
    return;
  }

  const org = db.prepare("SELECT id, name FROM organisations WHERE id = ?").get(orgId) as
    | { id: number; name: string }
    | undefined;
  if (!org) {
    res.status(404).json({ error: "Organisation not found." });
    return;
  }

  const reason = String(req.body?.reason || "").trim();
  if (!reason || reason.length < 5 || reason.length > 500) {
    res.status(400).json({ error: "Please provide a reason between 5 and 500 characters." });
    return;
  }

  db.prepare(
    `INSERT INTO org_payment_access_revocations (org_id, revoked_by, reason, revoked_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(org_id) DO UPDATE SET
       revoked_by = excluded.revoked_by,
       reason = excluded.reason,
       revoked_at = excluded.revoked_at`
  ).run(orgId, req.user!.id, reason);

  logAudit(req.user!.id, "admin.reset_payment_access", req, {
    org_id: orgId,
    organisation_name: org.name,
    reason,
  });
  res.json({ updated: true, org_id: orgId, has_paid_access: false });
});

app.get("/api/admin/source-docs", requireAdmin, (_req, res) => {
'@ "admin payment-access reset endpoint"

# 5. A verified new successful mock payment clears the active revocation.
Replace-Once "server.ts" @'
    logAudit(req.user!.id, "payments.mock_checkout", req, { reference: ref, status, total_amount: calc.total_amount });
'@ @'
    if (status === "success") {
      db.prepare("DELETE FROM org_payment_access_revocations WHERE org_id = ?").run(orgId);
    }
    logAudit(req.user!.id, "payments.mock_checkout", req, { reference: ref, status, total_amount: calc.total_amount });
'@ "mock payment restoration"

# 6. A Paystack verification that confirms a successful payment restores access.
Replace-Once "server.ts" @'
    db.prepare("UPDATE payments SET status = 'success', paid_at = datetime('now') WHERE id = ?").run(payment.id);
    logAudit(req.user!.id, "payments.verify_success", req, { reference: ref });
'@ @'
    db.prepare("UPDATE payments SET status = 'success', paid_at = datetime('now') WHERE id = ?").run(payment.id);
    db.prepare("DELETE FROM org_payment_access_revocations WHERE org_id = ?").run(payment.org_id);
    logAudit(req.user!.id, "payments.verify_success", req, { reference: ref });
'@ "Paystack verification restoration"

# 7. A valid Paystack success webhook also restores access.
Replace-Once "server.ts" @'
    if (payment && payment.status !== "success" && amountKobo === payment.total_amount * 100) {
      db.prepare("UPDATE payments SET status = 'success', paid_at = datetime('now') WHERE id = ?").run(payment.id);
    }
'@ @'
    if (payment && payment.status !== "success" && amountKobo === payment.total_amount * 100) {
      db.prepare("UPDATE payments SET status = 'success', paid_at = datetime('now') WHERE id = ?").run(payment.id);
      const paymentOrg = db.prepare("SELECT org_id FROM payments WHERE id = ?").get(payment.id) as { org_id: number } | undefined;
      if (paymentOrg) {
        db.prepare("DELETE FROM org_payment_access_revocations WHERE org_id = ?").run(paymentOrg.org_id);
      }
    }
'@ "Paystack webhook restoration"

# 8. Add the Admin page action handler.
Replace-Once "src\pages\Admin.tsx" @'
  const handleOverride = async (orgId: number) => {
    const raw = window.prompt("Enter custom override fee in NGN (leave blank to clear override):");
    if (raw === null) return;
    const reason = raw.trim() ? window.prompt("Reason for administrative fee override:") || "Approved waiver/discount" : "";
    await api.post(`/api/admin/orgs/${orgId}/fee-override`, {
      amount: raw.trim() ? Number(raw) : null,
      reason,
    });
    setNotice("Organisation fee override updated and logged.");
    await loadAll();
  };
'@ @'
  const handleOverride = async (orgId: number) => {
    const raw = window.prompt("Enter custom override fee in NGN (leave blank to clear override):");
    if (raw === null) return;
    const reason = raw.trim() ? window.prompt("Reason for administrative fee override:") || "Approved waiver/discount" : "";
    await api.post(`/api/admin/orgs/${orgId}/fee-override`, {
      amount: raw.trim() ? Number(raw) : null,
      reason,
    });
    setNotice("Organisation fee override updated and logged.");
    await loadAll();
  };

  const handleResetPaymentAccess = async (org: any) => {
    if (!org.has_paid_access) {
      setNotice(`${org.name} is already in the unpaid state.`);
      return;
    }
    const confirmed = window.confirm(
      `Reset payment access for ${org.name}? This will block policy generation, assessments and protected downloads. Existing payment records and receipts will be preserved.`
    );
    if (!confirmed) return;

    const reason = window.prompt("Enter the administrative reason for resetting payment access:");
    if (reason === null) return;
    if (reason.trim().length < 5) {
      setError("Please provide a reason of at least 5 characters.");
      return;
    }

    setError(null);
    setNotice(null);
    try {
      await api.post(`/api/admin/orgs/${org.id}/reset-payment-access`, { reason: reason.trim() });
      setNotice(`Payment access for ${org.name} has been reset. Payment history was preserved.`);
      await loadAll();
    } catch (err) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Failed to reset payment access.");
    }
  };
'@ "Admin reset action handler"

# 9. Show status and reset action in the Organisations table.
Replace-Once "src\pages\Admin.tsx" @'
                <th className="py-2 pr-4">Fee Override</th>
                <th className="py-2">Action</th>
'@ @'
                <th className="py-2 pr-4">Fee Override</th>
                <th className="py-2 pr-4">Payment Access</th>
                <th className="py-2">Actions</th>
'@ "organisation table headings"

Replace-Once "src\pages\Admin.tsx" @'
                  <td className="py-3">
                    <button onClick={() => handleOverride(o.id)} className="font-semibold text-[#008751] hover:underline">
                      Override Fee
                    </button>
                  </td>
'@ @'
                  <td className="py-3 pr-4">
                    <span className={o.has_paid_access ? "font-semibold text-[#008751]" : "font-semibold text-[#E4002B]"}>
                      {o.has_paid_access ? "Paid & Active" : "Unpaid"}
                    </span>
                  </td>
                  <td className="py-3">
                    <div className="flex flex-col items-start gap-2">
                      <button onClick={() => handleOverride(o.id)} className="font-semibold text-[#008751] hover:underline">
                        Override Fee
                      </button>
                      {o.has_paid_access ? (
                        <button
                          onClick={() => handleResetPaymentAccess(o)}
                          className="font-semibold text-[#E4002B] hover:underline"
                        >
                          Reset Payment Access
                        </button>
                      ) : (
                        <span className="text-[#6B7280]">Access already unpaid</span>
                      )}
                    </div>
                  </td>
'@ "organisation payment reset button"

Write-Host ""
Write-Host "Payment-access reset implementation applied." -ForegroundColor Green
Write-Host "Backup: $backup"
Write-Host "Updated: server\db.ts, server.ts, src\pages\Admin.tsx"
Write-Host "No commit or push was performed."
Write-Host ""
Write-Host "Next run: npm run lint"
