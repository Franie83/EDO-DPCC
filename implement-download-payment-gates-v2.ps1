$ErrorActionPreference = "Stop"

function Replace-ExactlyOnce {
    param([string]$Text, [string]$Old, [string]$New, [string]$Description)
    $Old = $Old.Replace("`r`n", "`n")
    $New = $New.Replace("`r`n", "`n")
    $count = ([regex]::Matches($Text, [regex]::Escape($Old))).Count
    if ($count -ne 1) { throw "Expected one match for '$Description'; found $count. No source files have been written." }
    return $Text.Replace($Old, $New)
}

$files = @{
    "server.ts" = [System.IO.File]::ReadAllText((Resolve-Path ".\server.ts")).Replace("`r`n", "`n")
    "src\components\CheckoutModal.tsx" = [System.IO.File]::ReadAllText((Resolve-Path ".\src\components\CheckoutModal.tsx")).Replace("`r`n", "`n")
    "src\pages\AssessPolicy.tsx" = [System.IO.File]::ReadAllText((Resolve-Path ".\src\pages\AssessPolicy.tsx")).Replace("`r`n", "`n")
    "src\pages\GeneratePolicy.tsx" = [System.IO.File]::ReadAllText((Resolve-Path ".\src\pages\GeneratePolicy.tsx")).Replace("`r`n", "`n")
}

$old = @'
  if (!row || (req.user?.role !== "super_admin" && row.org_id !== req.user?.org_id)) {
    res.status(404).json({ error: "Policy not found." });
    return;
  }

  if (fmt === "docx") {
'@
$new = @'
  if (!row || (req.user?.role !== "super_admin" && row.org_id !== req.user?.org_id)) {
    res.status(404).json({ error: "Policy not found." });
    return;
  }

  if (req.user?.role !== "super_admin" && !orgHasPaidAccess(row.org_id)) {
    res.status(402).json({ error: "Payment required to download policy exports." });
    return;
  }
  if (fmt !== "pdf" && fmt !== "docx") {
    res.status(400).json({ error: "Unsupported export format. Use pdf or docx." });
    return;
  }

  if (fmt === "docx") {
'@
$files["server.ts"] = Replace-ExactlyOnce $files["server.ts"] $old $new "policy export payment gate"

$old = @'
  if (!row || (req.user?.role !== "super_admin" && Number(row.org_id) !== req.user?.org_id)) {
    res.status(404).json({ error: "Assessment not found." });
    return;
  }
  const pdf = await buildAssessmentReportPdfBuffer(String(row.org_name), {
'@
$new = @'
  if (!row || (req.user?.role !== "super_admin" && Number(row.org_id) !== req.user?.org_id)) {
    res.status(404).json({ error: "Assessment not found." });
    return;
  }
  if (req.user?.role !== "super_admin" && !orgHasPaidAccess(Number(row.org_id))) {
    res.status(402).json({ error: "Payment required to download assessment reports." });
    return;
  }
  const pdf = await buildAssessmentReportPdfBuffer(String(row.org_name), {
'@
$files["server.ts"] = Replace-ExactlyOnce $files["server.ts"] $old $new "assessment report payment gate"

$old = '  initialFeeItemId?: number;'
$new = @'
  initialFeeItemId?: number;
  onSuccess?: () => void | Promise<void>;
'@
$files["src\components\CheckoutModal.tsx"] = Replace-ExactlyOnce $files["src\components\CheckoutModal.tsx"] $old $new "checkout callback prop"

$old = '  initialFeeItemId,'
$new = @'
  initialFeeItemId,
  onSuccess,
'@
$files["src\components\CheckoutModal.tsx"] = Replace-ExactlyOnce $files["src\components\CheckoutModal.tsx"] $old $new "checkout callback destructuring"

$old = '          await fetchOrgContext();'
$new = @'
          await fetchOrgContext();
          await onSuccess?.();
'@
$files["src\components\CheckoutModal.tsx"] = Replace-ExactlyOnce $files["src\components\CheckoutModal.tsx"] $old $new "checkout callback invocation"

$old = '  const [checkoutOpen, setCheckoutOpen] = useState(false);'
$new = @'
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [pendingDownload, setPendingDownload] = useState(false);
'@
$files["src\pages\AssessPolicy.tsx"] = Replace-ExactlyOnce $files["src\pages\AssessPolicy.tsx"] $old $new "assessment pending download state"

$old = @'
  const downloadPdfReport = async () => {
    if (!selected) return;
    const res = await api.get(`/api/assessments/${selected.id}/report`, { responseType: "blob" });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ndpa_assessment_${selected.id}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };
'@
$new = @'
  const downloadPdfReport = async (afterPayment = false) => {
    if (!selected) return;
    if (!hasPaidAccess && !afterPayment) {
      setPendingDownload(true);
      setCheckoutOpen(true);
      return;
    }
    try {
      const res = await api.get(`/api/assessments/${selected.id}/report`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ndpa_assessment_${selected.id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 402) {
        setPendingDownload(true);
        setCheckoutOpen(true);
        return;
      }
      setError("Unable to download the assessment report. Please try again.");
    }
  };
'@
$files["src\pages\AssessPolicy.tsx"] = Replace-ExactlyOnce $files["src\pages\AssessPolicy.tsx"] $old $new "assessment report download handler"

$old = 'onClick={downloadPdfReport}'
$new = 'onClick={() => downloadPdfReport()}'
$files["src\pages\AssessPolicy.tsx"] = Replace-ExactlyOnce $files["src\pages\AssessPolicy.tsx"] $old $new "assessment report button callback"

$old = '      <CheckoutModal open={checkoutOpen} onClose={() => setCheckoutOpen(false)} />'
$new = @'
      <CheckoutModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        onSuccess={async () => {
          if (pendingDownload) {
            setPendingDownload(false);
            setCheckoutOpen(false);
            await downloadPdfReport(true);
          }
        }}
      />
'@
$files["src\pages\AssessPolicy.tsx"] = Replace-ExactlyOnce $files["src\pages\AssessPolicy.tsx"] $old $new "assessment checkout resume callback"

$old = '  const [checkoutOpen, setCheckoutOpen] = useState(false);'
$new = @'
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [pendingDownload, setPendingDownload] = useState<"pdf" | "docx" | null>(null);
'@
$files["src\pages\GeneratePolicy.tsx"] = Replace-ExactlyOnce $files["src\pages\GeneratePolicy.tsx"] $old $new "policy pending download state"

$old = @'
  const handleDownload = async (fmt: "pdf" | "docx") => {
    if (!selected) return;
    const res = await api.get(`/api/policies/${selected.id}/export/${fmt}`, { responseType: "blob" });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selected.policy_type}_policy_v${selected.version}.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  };
'@
$new = @'
  const handleDownload = async (fmt: "pdf" | "docx", afterPayment = false) => {
    if (!selected) return;
    if (!hasPaidAccess && !afterPayment) {
      setPendingDownload(fmt);
      setCheckoutOpen(true);
      return;
    }
    try {
      const res = await api.get(`/api/policies/${selected.id}/export/${fmt}`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${selected.policy_type}_policy_v${selected.version}.${fmt}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 402) {
        setPendingDownload(fmt);
        setCheckoutOpen(true);
        return;
      }
      setError(`Unable to download the ${fmt.toUpperCase()} policy. Please try again.`);
    }
  };
'@
$files["src\pages\GeneratePolicy.tsx"] = Replace-ExactlyOnce $files["src\pages\GeneratePolicy.tsx"] $old $new "policy export download handler"

$old = '      <CheckoutModal open={checkoutOpen} onClose={() => setCheckoutOpen(false)} />'
$new = @'
      <CheckoutModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        onSuccess={async () => {
          if (pendingDownload) {
            const requestedFormat = pendingDownload;
            setPendingDownload(null);
            setCheckoutOpen(false);
            await handleDownload(requestedFormat, true);
          }
        }}
      />
'@
$files["src\pages\GeneratePolicy.tsx"] = Replace-ExactlyOnce $files["src\pages\GeneratePolicy.tsx"] $old $new "policy checkout resume callback"

# All replacements validated before any source file is written.
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupDir = Join-Path ".\_payment-gate-backup" $stamp
foreach ($relativePath in $files.Keys) {
    $source = Resolve-Path (".\" + $relativePath)
    $backup = Join-Path $backupDir $relativePath
    New-Item -ItemType Directory -Force -Path (Split-Path $backup -Parent) | Out-Null
    Copy-Item -LiteralPath $source.Path -Destination $backup
}
foreach ($relativePath in $files.Keys) {
    $destination = (Resolve-Path (".\" + $relativePath)).Path
    [System.IO.File]::WriteAllText($destination, $files[$relativePath], [System.Text.UTF8Encoding]::new($false))
}
Write-Host "Payment download gates implemented successfully." -ForegroundColor Green
Write-Host "Backup: $backupDir"
Write-Host "Updated: server.ts, CheckoutModal.tsx, AssessPolicy.tsx, GeneratePolicy.tsx"
Write-Host "No commit or push was performed."
