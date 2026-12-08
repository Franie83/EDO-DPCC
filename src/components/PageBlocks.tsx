import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import DOMPurify from "dompurify";
import { ChevronDown, Download, CheckCircle2 } from "lucide-react";
import { api } from "../lib/api";

export interface PageBlock {
  id: string;
  type: string;
  props: Record<string, any>;
}

export interface LiveStats {
  total_orgs: number;
  total_policies: number;
  avg_score: number;
}

export function StaffCalculatorWidget() {
  const [staff, setStaff] = useState(35);
  const [feeItems, setFeeItems] = useState<Array<{ id: number; name: string; pricing_type: string; applies_to: string }>>([]);
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null);
  const [calc, setCalc] = useState<{ tier_matched: string; amount: number; vat: number; total_amount: number } | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    api
      .get("/api/pricing/fee-items")
      .then((r) => {
        const active = r.data.filter((x: { is_active: boolean }) => x.is_active);
        setFeeItems(active);
        if (active[0]) {
          setSelectedItemId(active[0].id);
        } else {
          setSelectedItemId(null);
          setCalc(null);
        }
      })
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!selectedItemId) {
      setCalc(null);
      return;
    }
    api
      .post("/api/pricing/calculate", { fee_item_id: selectedItemId, staff_count: Math.max(1, staff) })
      .then((r) => setCalc(r.data))
      .catch(() => setCalc(null));
  }, [staff, selectedItemId]);

  if (loaded && feeItems.length === 0) {
    return (
      <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 text-sm text-[#3B5E4A]">
        No active fee items are currently configured in Fee Items &amp; Tiers.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
      <div className="grid gap-6 md:grid-cols-2 md:items-center">
        <div className="space-y-4">
          <p className="text-xs font-medium text-[#008751]">Interactive Fee Estimator</p>
          <h3 className="font-display text-xl font-bold text-[#0A2E1A]">Calculate Your Staff-Based Compliance Fee</h3>
          <div>
            <label className="block text-xs font-medium text-[#3B5E4A]">Select Service</label>
            <select
              value={selectedItemId ?? ""}
              onChange={(e) => setSelectedItemId(e.target.value ? Number(e.target.value) : null)}
              className="mt-1 w-full rounded-lg border border-[#D9EAE0] bg-white px-3 py-2.5 text-sm text-[#0A2E1A]"
            >
              {feeItems.map((fi) => (
                <option key={fi.id} value={fi.id}>
                  {fi.name} ({fi.pricing_type === "staff_based" ? "Staff-Based" : "Fixed"})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#3B5E4A]">Organisation Staff Count</label>
            <input
              type="number"
              min={1}
              value={staff}
              onChange={(e) => setStaff(Math.max(1, Number(e.target.value)))}
              className="mt-1 w-full rounded-lg border border-[#008751] px-3 py-2.5 font-mono text-base font-semibold tabular-nums text-[#0A2E1A]"
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#D9EAE0] bg-[#F8FFF9] p-6 tabular-nums">
          <p className="text-xs font-medium text-[#3B5E4A]">Estimated Fee ({calc?.tier_matched || "Calculating..."})</p>
          <p className="mt-2 font-mono text-3xl font-bold text-[#008751]">
            ₦{calc ? calc.amount.toLocaleString("en-NG") : "—"}
          </p>
          <div className="mt-4 space-y-1.5 border-t border-[#D9EAE0] pt-3 text-xs text-[#3B5E4A]">
            <div className="flex justify-between">
              <span>VAT (7.5%)</span>
              <span className="font-mono">₦{calc ? calc.vat.toLocaleString("en-NG") : "—"}</span>
            </div>
            <div className="flex justify-between font-semibold text-[#0A2E1A]">
              <span>Total Payable</span>
              <span className="font-mono">₦{calc ? calc.total_amount.toLocaleString("en-NG") : "—"}</span>
            </div>
          </div>
          <Link
            to="/login"
            className="mt-5 inline-flex w-full items-center justify-center rounded-lg bg-[#008751] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#006B40]"
          >
            Proceed to Onboarding &amp; Checkout
          </Link>
        </div>
      </div>
    </div>
  );
}

export function BlockRenderer({
  block,
  stats,
  editable,
  selected,
  onSelect,
}: {
  block: PageBlock;
  stats: LiveStats;
  editable?: boolean;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [contactSent, setContactSent] = useState(false);
  const [newsletterSent, setNewsletterSent] = useState(false);

  const p = block.props || {};
  const wrapperClass = editable
    ? `relative cursor-pointer transition-all ${selected ? "ring-2 ring-[#008751] ring-offset-2" : "hover:ring-1 hover:ring-[#008751]/50"}`
    : "";

  const content = (() => {
    switch (block.type) {
      case "hero_banner":
        return (
          <section className="mx-auto max-w-6xl px-6 py-12 lg:py-16">
            <div className="grid items-stretch gap-10 lg:grid-cols-12">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-semibold text-[#008751]">{p.eyebrow || "Edo State MCDE"}</p>
                <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-[#0A2E1A] sm:text-5xl [text-wrap:balance]">
                  {p.headline || "NDPA 2023 Compliance Co-Pilot"}
                </h1>
                <p className="mt-5 text-base leading-relaxed text-[#3B5E4A] max-w-xl">
                  {p.subheadline}
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <Link
                    to={p.ctaLink || "/login"}
                    className="rounded-lg bg-[#008751] px-5 py-3 text-sm font-semibold text-white hover:bg-[#006B40] whitespace-nowrap"
                  >
                    {p.ctaText || "Get Started"}
                  </Link>
                  {p.secondaryText && (
                    <Link
                      to={p.secondaryLink || "/page/pricing"}
                      className="rounded-lg border border-[#D9EAE0] bg-white px-5 py-3 text-sm font-semibold text-[#0A2E1A] hover:border-[#008751] whitespace-nowrap"
                    >
                      {p.secondaryText}
                    </Link>
                  )}
                </div>
              </div>
              <div className="lg:col-span-6">
                <div className="h-full min-h-[280px] overflow-hidden rounded-xl border border-[#D9EAE0] bg-[#E6F2EB]">
                  {p.imageUrl ? (
                    <img
                      src={p.imageUrl}
                      alt={p.headline || "Edo State Digital Economy Hub"}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center p-8 text-sm text-[#3B5E4A]">
                      Edo State Digital Governance
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        );

      case "text_image":
        return (
          <section className="mx-auto max-w-6xl px-6 py-12">
            <div className="grid items-stretch gap-10 lg:grid-cols-12">
              <div className="lg:col-span-6 flex flex-col justify-center">
                {p.eyebrow && <p className="text-xs font-semibold text-[#008751]">{p.eyebrow}</p>}
                <h2 className="mt-2 font-display text-2xl font-bold text-[#0A2E1A] sm:text-3xl">{p.title}</h2>
                <p className="mt-4 text-base leading-relaxed text-[#3B5E4A]">{p.body}</p>
              </div>
              <div className="lg:col-span-6">
                <div className="h-full min-h-[240px] overflow-hidden rounded-xl border border-[#D9EAE0] bg-[#E6F2EB]">
                  {p.imageUrl && (
                    <img src={p.imageUrl} alt={p.title || "Compliance"} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                  )}
                </div>
              </div>
            </div>
          </section>
        );

      case "stats_counter":
        return (
          <section className="border-y border-[#D9EAE0] bg-white">
            <div className="mx-auto max-w-6xl px-6 py-10">
              {p.title && <p className="text-xs font-semibold text-[#3B5E4A]">{p.title}</p>}
              <div className="mt-4 grid gap-8 sm:grid-cols-3">
                {(p.items || []).map((item: { label: string; dynamicKey?: keyof LiveStats; value?: string; suffix?: string }, i: number) => {
                  const val = item.dynamicKey ? stats[item.dynamicKey] : item.value;
                  return (
                    <div key={i}>
                      <p className="font-mono text-3xl font-bold text-[#008751] tabular-nums">
                        {val}
                        {item.suffix || ""}
                      </p>
                      <p className="mt-1 text-sm text-[#3B5E4A]">{item.label}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        );

      case "how_it_works":
        return (
          <section className="mx-auto max-w-6xl px-6 py-14">
            <h2 className="font-display text-2xl font-bold text-[#0A2E1A]">{p.title || "How It Works"}</h2>
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {(p.steps || []).map((st: { step: string; title: string; desc: string }, i: number) => (
                <div key={i} className="rounded-xl border border-[#D9EAE0] bg-white p-6">
                  <p className="font-mono text-sm font-semibold text-[#008751]">{st.step}</p>
                  <h3 className="mt-2 font-display text-base font-semibold text-[#0A2E1A]">{st.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#3B5E4A]">{st.desc}</p>
                </div>
              ))}
            </div>
          </section>
        );

      case "three_col_features":
        return (
          <section className="mx-auto max-w-6xl px-6 py-12">
            <h2 className="font-display text-2xl font-bold text-[#0A2E1A]">{p.title || "Sectors Supported"}</h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {(p.items || []).map((item: { title: string; desc: string; link?: string; imageUrl?: string }, i: number) => (
                <div key={i} className="overflow-hidden rounded-xl border border-[#D9EAE0] bg-white flex flex-col">
                  {item.imageUrl && (
                    <img src={item.imageUrl} alt={item.title} referrerPolicy="no-referrer" className="h-44 w-full object-cover" />
                  )}
                  <div className="p-6 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="font-display text-base font-semibold text-[#0A2E1A]">{item.title}</h3>
                      <p className="mt-2 text-sm text-[#3B5E4A]">{item.desc}</p>
                    </div>
                    {item.link && (
                      <Link to={item.link} className="mt-4 inline-block text-xs font-semibold text-[#008751] hover:underline">
                        Learn more
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        );

      case "pricing_table":
        return (
          <section className="mx-auto max-w-6xl px-6 py-12">
            <h2 className="mb-6 font-display text-2xl font-bold text-[#0A2E1A]">{p.title || "Compliance Fee Calculator"}</h2>
            <StaffCalculatorWidget />
          </section>
        );

      case "faq_accordion":
        return (
          <section className="mx-auto max-w-4xl px-6 py-12">
            <h2 className="font-display text-2xl font-bold text-[#0A2E1A]">{p.title || "Frequently Asked Questions"}</h2>
            <div className="mt-6 divide-y divide-[#D9EAE0] rounded-xl border border-[#D9EAE0] bg-white">
              {(p.items || []).map((item: { q: string; a: string }, i: number) => (
                <div key={i} className="p-5">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(openFaq === i ? null : i)}
                    className="flex w-full items-center justify-between gap-4 text-left font-display text-sm font-semibold text-[#0A2E1A]"
                  >
                    <span>{item.q}</span>
                    <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${openFaq === i ? "rotate-180" : ""}`} />
                  </button>
                  {openFaq === i && <p className="mt-3 text-sm leading-relaxed text-[#3B5E4A]">{item.a}</p>}
                </div>
              ))}
            </div>
          </section>
        );

      case "cta_banner": {
        const isRed = p.variant === "red";
        return (
          <section className="mx-auto max-w-6xl px-6 py-12">
            <div className={`rounded-xl p-8 sm:p-10 text-white ${isRed ? "bg-[#E4002B]" : "bg-[#008751]"}`}>
              <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
                <div>
                  <h2 className="font-display text-2xl font-bold">{p.headline}</h2>
                  <p className="mt-2 text-sm text-white/90">{p.subtext}</p>
                </div>
                <Link
                  to={p.ctaLink || "/login"}
                  className="rounded-lg bg-white px-5 py-3 text-sm font-semibold text-[#0A2E1A] hover:bg-[#F8FFF9] whitespace-nowrap shrink-0"
                >
                  {p.ctaText || "Continue"}
                </Link>
              </div>
            </div>
          </section>
        );
      }

      case "announcement_bar":
        return (
          <div className="bg-[#E4002B] px-6 py-2.5 text-center text-xs font-medium text-white">
            {p.text || "Edo State MCDE Notice: Annual NDPA Compliance Audit Returns Window Open."}
          </div>
        );

      case "compliance_score_widget":
        return (
          <section className="mx-auto max-w-6xl px-6 py-10">
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 flex flex-wrap items-center justify-between gap-6">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#0A2E1A]">{p.title || "Edo Compliance Benchmark"}</h3>
                <p className="mt-1 text-sm text-[#3B5E4A]">{p.description}</p>
              </div>
              <div className="flex items-center gap-8 tabular-nums">
                <div>
                  <p className="font-mono text-2xl font-bold text-[#008751]">{stats.avg_score}%</p>
                  <p className="text-xs text-[#3B5E4A]">Average Score</p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-bold text-[#0A2E1A]">{stats.total_orgs}</p>
                  <p className="text-xs text-[#3B5E4A]">Active Orgs</p>
                </div>
              </div>
            </div>
          </section>
        );

      case "testimonials":
        return (
          <section className="mx-auto max-w-6xl px-6 py-12">
            <h2 className="font-display text-2xl font-bold text-[#0A2E1A]">{p.title || "Organisations in Edo State"}</h2>
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              {(p.items || []).map((t: { quote: string; author: string; role: string }, i: number) => (
                <blockquote key={i} className="rounded-xl border border-[#D9EAE0] bg-white p-6">
                  <p className="text-sm leading-relaxed text-[#0A2E1A]">&ldquo;{t.quote}&rdquo;</p>
                  <footer className="mt-4 text-xs text-[#3B5E4A]">
                    <span className="font-semibold text-[#0A2E1A]">{t.author}</span> · {t.role}
                  </footer>
                </blockquote>
              ))}
            </div>
          </section>
        );

      case "image_gallery":
        return (
          <section className="mx-auto max-w-6xl px-6 py-10">
            <h2 className="mb-6 font-display text-xl font-bold text-[#0A2E1A]">{p.title || "Gallery"}</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {(p.images || []).map((url: string, i: number) => (
                <img key={i} src={url} alt={`Gallery ${i + 1}`} referrerPolicy="no-referrer" className="h-48 w-full rounded-xl border border-[#D9EAE0] object-cover" />
              ))}
            </div>
          </section>
        );

      case "video_embed":
        return (
          <section className="mx-auto max-w-4xl px-6 py-10">
            <h2 className="mb-4 font-display text-xl font-bold text-[#0A2E1A]">{p.title || "Briefing Video"}</h2>
            <div className="aspect-video overflow-hidden rounded-xl border border-[#D9EAE0] bg-[#0A2E1A]/5 flex items-center justify-center text-sm text-[#3B5E4A]">
              {p.embedUrl ? (
                <iframe src={p.embedUrl} title={p.title || "Video"} className="h-full w-full" allowFullScreen />
              ) : (
                <span>Configure video URL in Block Properties</span>
              )}
            </div>
          </section>
        );

      case "contact_form":
        return (
          <section className="mx-auto max-w-3xl px-6 py-10">
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
              <h2 className="font-display text-xl font-bold text-[#0A2E1A]">{p.title || "Contact Edo MCDE Helpdesk"}</h2>
              {contactSent ? (
                <div className="mt-4 flex items-center gap-2 text-sm text-[#008751]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Enquiry received by Edo State MCDE Compliance Desk.</span>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setContactSent(true);
                  }}
                  className="mt-4 space-y-3"
                >
                  <input required placeholder="Full Name" className="w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
                  <input required type="email" placeholder="Work Email" className="w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
                  <textarea required rows={3} placeholder="Compliance inquiry" className="w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
                  <button type="submit" className="rounded-lg bg-[#008751] px-4 py-2 text-xs font-semibold text-white hover:bg-[#006B40]">
                    Send Message
                  </button>
                </form>
              )}
            </div>
          </section>
        );

      case "newsletter":
        return (
          <section className="mx-auto max-w-4xl px-6 py-10">
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-[#0A2E1A]">{p.title || "NDPC Regulatory Alerts"}</h3>
                <p className="text-xs text-[#3B5E4A]">{p.subtitle || "Receive Edo State MCDE guidance updates."}</p>
              </div>
              {newsletterSent ? (
                <span className="text-xs font-semibold text-[#008751]">Subscribed</span>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setNewsletterSent(true);
                  }}
                  className="flex gap-2"
                >
                  <input required type="email" placeholder="Email address" className="rounded-lg border border-[#D9EAE0] px-3 py-2 text-xs" />
                  <button className="rounded-lg bg-[#008751] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap">Subscribe</button>
                </form>
              )}
            </div>
          </section>
        );

      case "data_table":
        return (
          <section className="mx-auto max-w-5xl px-6 py-10">
            <h2 className="mb-4 font-display text-xl font-bold text-[#0A2E1A]">{p.title || "Compliance Matrix"}</h2>
            <div className="overflow-x-auto rounded-xl border border-[#D9EAE0] bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#D9EAE0] bg-[#F8FFF9] text-[#3B5E4A]">
                  <tr>
                    {(p.headers || ["Requirement", "NDPA Ref", "Deadline"]).map((h: string, i: number) => (
                      <th key={i} className="px-4 py-3 font-semibold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D9EAE0]">
                  {(p.rows || [["Breach Notification", "Section 40", "72 Hours"], ["DSAR Response", "Section 34", "30 Days"]]).map((row: string[], i: number) => (
                    <tr key={i}>
                      {row.map((cell, j) => (
                        <td key={j} className="px-4 py-3">{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );

      case "logo_marquee":
        return (
          <section className="mx-auto max-w-6xl px-6 py-8">
            <p className="text-center text-xs font-medium text-[#3B5E4A]">{p.title || "Supported Institutional Ecosystem"}</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-8 text-sm font-semibold text-[#0A2E1A]">
              {(p.logos || ["Edo MCDE", "EDODiDA", "EDO ICTA", "NDPC Aligned"]).map((name: string, i: number) => (
                <span key={i}>{name}</span>
              ))}
            </div>
          </section>
        );

      case "team":
        return (
          <section className="mx-auto max-w-6xl px-6 py-10">
            <h2 className="mb-6 font-display text-xl font-bold text-[#0A2E1A]">{p.title || "Compliance Directorate"}</h2>
            <div className="grid gap-6 sm:grid-cols-3">
              {(p.members || []).map((m: { name: string; role: string }, i: number) => (
                <div key={i} className="rounded-xl border border-[#D9EAE0] bg-white p-5">
                  <p className="font-display text-sm font-semibold text-[#0A2E1A]">{m.name}</p>
                  <p className="mt-1 text-xs text-[#3B5E4A]">{m.role}</p>
                </div>
              ))}
            </div>
          </section>
        );

      case "document_download_list":
        return (
          <section className="mx-auto max-w-4xl px-6 py-10">
            <h2 className="mb-4 font-display text-xl font-bold text-[#0A2E1A]">{p.title || "Official Reference Documents"}</h2>
            <div className="divide-y divide-[#D9EAE0] rounded-xl border border-[#D9EAE0] bg-white">
              {(p.docs || [{ title: "NDPA 2023 Official Act", meta: "PDF · Federal Republic of Nigeria" }]).map((d: { title: string; meta: string }, i: number) => (
                <div key={i} className="flex items-center justify-between p-4 text-sm">
                  <div>
                    <p className="font-medium text-[#0A2E1A]">{d.title}</p>
                    <p className="text-xs text-[#3B5E4A]">{d.meta}</p>
                  </div>
                  <Link to="/login" className="inline-flex items-center gap-1 text-xs font-semibold text-[#008751]">
                    <Download className="h-3.5 w-3.5" />
                    <span>Access</span>
                  </Link>
                </div>
              ))}
            </div>
          </section>
        );

      case "countdown":
        return (
          <section className="mx-auto max-w-4xl px-6 py-8">
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 text-center">
              <p className="text-xs font-medium text-[#E4002B]">{p.label || "Annual Compliance Audit Return Window"}</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#0A2E1A] tabular-nums">{p.targetDate || "March 31, 2027"}</p>
            </div>
          </section>
        );

      case "custom_html":
        return (
          <section
            className="mx-auto max-w-6xl px-6 py-8 text-sm text-[#0A2E1A]"
            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(p.html || "<p>Custom HTML Section</p>") }}
          />
        );

      default:
        return null;
    }
  })();

  return (
    <div onClick={onSelect} className={wrapperClass}>
      {content}
    </div>
  );
}

export const BLOCK_LIBRARY: Array<{ type: string; label: string; defaultProps: Record<string, any> }> = [
  { type: "hero_banner", label: "Hero Banner", defaultProps: { eyebrow: "Edo State MCDE", headline: "NDPA 2023 Compliance Co-Pilot", subheadline: "Automated privacy policy drafting and clause-by-clause audit for Edo State organisations.", ctaText: "Start Onboarding", ctaLink: "/login", imageUrl: "/src/assets/images/hero_edo_digital_gov_1796745599517.jpg" } },
  { type: "text_image", label: "Text + Image", defaultProps: { eyebrow: "Guidance", title: "Built for Edo Organisations", body: "Meet statutory NDPA 2023 and NDPC GAID standards with verified legal citations.", imageUrl: "/src/assets/images/edo_compliance_workspace_1796745599816.jpg" } },
  { type: "three_col_features", label: "3-Col Features", defaultProps: { title: "Core Capabilities", items: [{ title: "Policy Drafting", desc: "External & Internal NDPA policies.", link: "/login" }, { title: "Gap Assessment", desc: "12-domain automated clause review.", link: "/login" }, { title: "Staff Fee Engine", desc: "Transparent MCDE staff tiers.", link: "/page/pricing" }] } },
  { type: "stats_counter", label: "Stats Counter", defaultProps: { title: "Live Edo Stats", items: [{ label: "Organisations", dynamicKey: "total_orgs", suffix: "" }, { label: "Policies Generated", dynamicKey: "total_policies", suffix: "" }, { label: "Avg Score", dynamicKey: "avg_score", suffix: "%" }] } },
  { type: "how_it_works", label: "How It Works Steps", defaultProps: { title: "Compliance Workflow", steps: [{ step: "01", title: "Onboard", desc: "Capture entity & staff count." }, { step: "02", title: "Unlock", desc: "Auto-calculated fee checkout." }, { step: "03", title: "Generate", desc: "Draft External & Internal policies." }, { step: "04", title: "Audit", desc: "Score and remediate gaps." }] } },
  { type: "pricing_table", label: "Pricing & Staff Calculator", defaultProps: { title: "Transparent Staff-Based Pricing" } },
  { type: "faq_accordion", label: "FAQ Accordion", defaultProps: { title: "Frequently Asked Questions", items: [{ q: "How does staff pricing work?", a: "Your fee updates automatically based on staff count tiers." }] } },
  { type: "testimonials", label: "Testimonials", defaultProps: { title: "Trusted Across Edo State", items: [{ quote: "We closed our NDPA Section 40 breach gaps in one afternoon.", author: "Osagie Ighodaro", role: "DPO, Benin Digital Ventures Ltd" }] } },
  { type: "cta_banner", label: "CTA Banner (Green/Red)", defaultProps: { variant: "green", headline: "Start Your NDPA 2023 Compliance Assessment", subtext: "An Initiative of Edo State Ministry of Communication and Digital Economy", ctaText: "Open Portal", ctaLink: "/login" } },
  { type: "image_gallery", label: "Image Gallery", defaultProps: { title: "Edo Digital Economy", images: ["/src/assets/images/hero_edo_digital_gov_1796745599517.jpg", "/src/assets/images/edo_msme_digital_1796745599428.jpg", "/src/assets/images/edo_mda_governance_1796745600838.jpg"] } },
  { type: "video_embed", label: "Video Embed", defaultProps: { title: "NDPA Compliance Briefing", embedUrl: "" } },
  { type: "contact_form", label: "Contact Form", defaultProps: { title: "Contact MCDE Helpdesk" } },
  { type: "newsletter", label: "Newsletter", defaultProps: { title: "Regulatory Updates", subtitle: "Stay aligned with NDPC directives." } },
  { type: "data_table", label: "Data Table", defaultProps: { title: "Statutory Deadlines", headers: ["Obligation", "Reference", "Timeline"], rows: [["Breach Notification", "NDPA Sec 40", "72 Hours"], ["DSAR Fulfilment", "NDPA Sec 34", "30 Days"]] } },
  { type: "announcement_bar", label: "Announcement Bar", defaultProps: { text: "Edo State MCDE Notice: Annual NDPA Compliance Audit Filing Window Open." } },
  { type: "logo_marquee", label: "Logo Marquee", defaultProps: { title: "Institutional Partners", logos: ["Edo MCDE", "EDODiDA", "EDO ICTA", "NDPC Compliant"] } },
  { type: "team", label: "Team", defaultProps: { title: "Governance Directorate", members: [{ name: "Edo State MCDE", role: "Lead Policy Authority" }, { name: "EDODiDA", role: "Digital Infrastructure Agency" }, { name: "EDO ICTA", role: "Technical Operations" }] } },
  { type: "document_download_list", label: "Document Download List", defaultProps: { title: "Legal Reference Library", docs: [{ title: "Nigeria Data Protection Act 2023", meta: "Primary Legislation" }, { title: "NDPC GAID 2025", meta: "Implementation Directive" }] } },
  { type: "countdown", label: "Countdown", defaultProps: { label: "CAR Filing Deadline", targetDate: "March 31, 2027" } },
  { type: "custom_html", label: "Custom HTML", defaultProps: { html: "<p>Custom sanitized HTML block for MCDE announcements.</p>" } },
  { type: "compliance_score_widget", label: "Compliance Score Widget", defaultProps: { title: "Live Edo State Compliance Benchmark", description: "Real-time aggregate score across onboarded organisations." } },
];
