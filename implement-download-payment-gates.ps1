$ErrorActionPreference = "Stop"

# Run this script from the project root:
# C:\Users\EDSG-JOOPSA\Documents\edo-state-data-protection-compliance-co-pilot-v2

$requiredFiles = @(
  "server.ts",
  "src\components\CheckoutModal.tsx",
  "src\pages\AssessPolicy.tsx",
  "src\pages\GeneratePolicy.tsx"
)

foreach ($file in $requiredFiles) {
  if (-not (Test-Path $file)) {
    throw "Required file not found: $file. Open PowerShell in the project root and run this script again."
  }
}

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupRoot = Join-Path ".\_payment-gate-backup" $stamp
New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null

foreach ($file in $requiredFiles) {
  $destination = Join-Path $backupRoot $file
  New-Item -ItemType Directory -Path (Split-Path $destination -Parent) -Force | Out-Null
  Copy-Item $file $destination
}
Write-Host "Backup created at $backupRoot" -ForegroundColor Green

function Replace-Once {
  param(
    [string]$Path,
    [string]$Old,
    [string]$New,
    [string]$Description
  )

  $content = [System.IO.File]::ReadAllText((Resolve-Path $Path))
  $count = ([regex]::Matches($content, [regex]::Escape($Old))).Count

  if ($count -ne 1) {
    throw "Expected exactly one match for '$Description' in $Path, found $count. No further changes were made. Restore from $backupRoot if needed."
  }

  $content = $content.Replace($Old, $New)
  [System.IO.File]::WriteAllText((Resolve-Path $Path), $content, [System.Text.UTF8Encoding]::new($false))
  Write-Host "Updated: $Description" -ForegroundColor Green
}

# 1) Server-side enforcement for policy PDF and DOCX exports.
Replace-Once "server.ts" @'
  if (!row || (req.user?.role !== "super_admin" && row.org_id !== req.user?.org_id)) {
    res.status(404).json({ error: "Policy not found." });
    return;
  }

  if (fmt === "docx") {
'@ @'
  if (!row || (req.user?.role !== "super_admin" && row.org_id !== req.user?.org_id)) {
    res.status(404).json({ error: "Policy not found." });
    return;
  }

  // Enforce payment at the download endpoint; frontend checks can be bypassed.
  if (req.user?.role !== "super_admin" && !orgHasPaidAccess(row.org_id)) {
    res.status(402).json({ error: "Payment required to download generated policies." });
    return;
  }

  if (fmt !== "pdf" && fmt !== "docx") {
    res.status(400).json({ error: "Unsupported policy export format." });
    return;
  }

  if (fmt === "docx") {
'@ "Policy export payment check"

# 2) Server-side enforcement for assessment report PDF.
Replace-Once "server.ts" @'
  if (!row || (req.user?.role !== "super_admin" && Number(row.org_id) !== req.user?.org_id)) {
    res.status(404).json({ error: "Assessment not found." });
    return;
  }
  const pdf = await buildAssessmentReportPdfBuffer(String(row.org_name), {
'@ @'
  if (!row || (req.user?.role !== "super_admin" && Number(row.org_id) !== req.user?.org_id)) {
    res.status(404).json({ error: "Assessment not found." });
    return;
  }

  // Enforce payment at the report endpoint, including direct API requests.
  if (req.user?.role !== "super_admin" && !orgHasPaidAccess(Number(row.org_id))) {
    res.status(402).json({ error: "Payment required to download assessment reports." });
    return;
  }

  const pdf = await buildAssessmentReportPdfBuffer(String(row.org_name), {
'@ "Assessment report payment check"

# 3) CheckoutModal: notify the requesting page after a successful mock payment.
Replace-Once "src\components\CheckoutModal.tsx" @'
  onClose,
  initialFeeItemId,
}: {
  open: boolean;
  onClose: () => void;
  initialFeeItemId?: number;
}) {
'@ @'
  onClose,
  initialFeeItemId,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  initialFeeItemId?: number;
  onSuccess?: () => void | Promise<void>;
}) {
'@ "CheckoutModal success callback prop"

Replace-Once "src\components\CheckoutModal.tsx" @'
        if (res.data.status === "success") {
          await fetchOrgContext();
        }
'@ @'
        if (res.data.status === "success") {
          await fetchOrgContext();
          await onSuccess?.();
        }
'@ "CheckoutModal success callback invocation"

# 4) Assessment page: preserve the existing assessment-payment gate,
#    but protect report downloads and resume them after successful checkout.
Replace-Once "src\pages\AssessPolicy.tsx" @'
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const loadAssessments = async () => {
'@ @'
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [downloadAfterPayment, setDownloadAfterPayment] = useState(false);

  const loadAssessments = async () => {
'@ "Assessment pending-download state"

Replace-Once "src\pages\AssessPolicy.tsx" @'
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
'@ @'
  const downloadPdfReport = async (afterPayment = false) => {
    if (!selected) return;

    if (!hasPaidAccess && !afterPayment) {
      setDownloadAfterPayment(true);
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
        setDownloadAfterPayment(true);
        setCheckoutOpen(true);
      } else {
        setError("Unable to download the assessment report. Please try again.");
      }
    }
  };
'@ "Assessment report download flow"

Replace-Once "src\pages\AssessPolicy.tsx" @'
      <CheckoutModal open={checkoutOpen} onClose={() => setCheckoutOpen(false)} />
'@ @'
      <CheckoutModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        onSuccess={async () => {
          if (downloadAfterPayment) {
            setDownloadAfterPayment(false);
            setCheckoutOpen(false);
            await downloadPdfReport(true);
          }
        }}
      />
'@ "Assessment checkout resume callback"

# 5) Policy page: preserve the existing generation gate,
#    but protect PDF/DOCX exports and resume the requested format after payment.
Replace-Once "src\pages\GeneratePolicy.tsx" @'
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);
'@ @'
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [pendingDownload, setPendingDownload] = useState<"pdf" | "docx" | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
'@ "Policy pending-download state"

Replace-Once "src\pages\GeneratePolicy.tsx" @'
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
'@ @'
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
      } else {
        setError("Unable to download the policy. Please try again.");
      }
    }
  };
'@ "Policy PDF/DOCX download flow"

Replace-Once "src\pages\GeneratePolicy.tsx" @'
      <CheckoutModal open={checkoutOpen} onClose={() => setCheckoutOpen(false)} />
'@ @'
      <CheckoutModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        onSuccess={async () => {
          if (pendingDownload) {
            const format = pendingDownload;
            setPendingDownload(null);
            setCheckoutOpen(false);
            await handleDownload(format, true);
          }
        }}
      />
'@ "Policy checkout resume callback"

Write-Host "`nAll requested payment-download changes have been applied." -ForegroundColor Green
Write-Host "Existing assessment and policy-generation payment gates were left unchanged." -ForegroundColor Green
Write-Host "`nRunning TypeScript/lint check..." -ForegroundColor Cyan

npm run lint
if ($LASTEXITCODE -ne 0) {
  Write-Warning "Lint failed. Do not commit or push. Review the errors above; backups are in $backupRoot"
  exit $LASTEXITCODE
}

Write-Host "`nLint passed. No Git commit or push was performed." -ForegroundColor Green
