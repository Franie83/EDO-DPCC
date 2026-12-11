import { useEffect, useState } from "react";
import { ArrowUp, ArrowDown, Copy, Trash2, Monitor, Smartphone, Plus, RotateCcw, Upload, X } from "lucide-react";
import { WorkspaceLayout } from "../components/Layout";
import { BLOCK_LIBRARY, BlockRenderer, LiveStats, PageBlock } from "../components/PageBlocks";
import { api } from "../lib/api";

interface PageMeta {
  id: number;
  slug: string;
  title: string;
  seo_title?: string;
  meta_description?: string;
  og_image_url?: string;
  status: string;
  show_in_menu: boolean;
  menu_order: number;
}

interface MediaAsset {
  id: number;
  filename: string;
  secure_url: string;
  mime_type: string;
  size_bytes: number;
}

const EDO_TEMPLATES: Record<string, { title: string; slug: string; blocks: PageBlock[] }> = {
  "Home Template": {
    title: "Home",
    slug: "/",
    blocks: [
      { id: "tpl-1", type: "hero_banner", props: BLOCK_LIBRARY[0].defaultProps },
      { id: "tpl-2", type: "stats_counter", props: BLOCK_LIBRARY[3].defaultProps },
      { id: "tpl-3", type: "how_it_works", props: BLOCK_LIBRARY[4].defaultProps },
    ],
  },
  "MSME Landing": {
    title: "For MSMEs",
    slug: "/for-msmes",
    blocks: [
      {
        id: "tpl-m1",
        type: "text_image",
        props: {
          eyebrow: "Edo MSMEs",
          title: "MSME NDPA Compliance Pack",
          body: "Built for startups and growing enterprises across Benin City and Edo State with dynamic staff-based pricing.",
          imageUrl: "/src/assets/images/edo_msme_digital_1796745599428.jpg",
        },
      },
      { id: "tpl-m2", type: "pricing_table", props: { title: "Calculate Your MSME Fee" } },
    ],
  },
  "Announcement": {
    title: "News & Notices",
    slug: "/news",
    blocks: [
      { id: "tpl-a1", type: "announcement_bar", props: { text: "Edo State MCDE Notice: NDPC Compliance Audit Return deadline approaching." } },
      {
        id: "tpl-a2",
        type: "cta_banner",
        props: {
          variant: "red",
          headline: "Submit Your Organisation Readiness Check",
          subtext: "Powered by Edo State Government",
          ctaText: "Start Now",
          ctaLink: "/login",
        },
      },
    ],
  },
  "FAQ": {
    title: "FAQs",
    slug: "/faq",
    blocks: [{ id: "tpl-f1", type: "faq_accordion", props: BLOCK_LIBRARY[6].defaultProps }],
  },
};

function LocalImageField({
  label,
  value,
  mediaItems,
  onChange,
  onUploaded,
}: {
  label: string;
  value?: string;
  mediaItems: MediaAsset[];
  onChange: (nextUrl: string) => void;
  onUploaded: () => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api.post("/api/media", fd);
      onChange(res.data.secure_url);
      onUploaded();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Image upload failed.";
      setUploadError(msg);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-[#D9EAE0] bg-[#F8FFF9] p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[#3B5E4A]">{label}</span>
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#E4002B] hover:underline"
          >
            <X className="h-3 w-3" />
            <span>Remove</span>
          </button>
        )}
      </div>

      {value && (
        <div className="overflow-hidden rounded-lg border border-[#D9EAE0] bg-white">
          <img src={value} alt={label} className="h-24 w-full object-cover" />
        </div>
      )}

      <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#008751] bg-white px-3 py-2 text-[11px] font-semibold text-[#008751] transition-colors hover:bg-[#E6F2EB]">
        <Upload className="h-3.5 w-3.5 shrink-0" />
        <span>{uploading ? "Uploading image..." : value ? "Replace from Device" : "Upload Image from Device"}</span>
        <input
          type="file"
          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
          className="sr-only"
          disabled={uploading}
          onChange={(e) => {
            const f = e.target.files?.[0] || null;
            e.target.value = "";
            void handleFileChange(f);
          }}
        />
      </label>

      {mediaItems.length > 0 && (
        <div>
          <label className="block text-[10px] font-medium text-[#3B5E4A]">Or reuse an uploaded image</label>
          <select
            value={mediaItems.some((m) => m.secure_url === value) ? value : ""}
            onChange={(e) => {
              if (e.target.value) onChange(e.target.value);
            }}
            className="mt-1 w-full rounded border border-[#D9EAE0] bg-white px-2 py-1 text-[11px] text-[#0A2E1A]"
          >
            <option value="">Select uploaded file...</option>
            {mediaItems.map((m) => (
              <option key={m.id} value={m.secure_url}>
                {m.filename}
              </option>
            ))}
          </select>
        </div>
      )}

      {uploadError && <p className="text-[11px] text-[#E4002B]">{uploadError}</p>}
    </div>
  );
}

export default function PageBuilder() {
  const [pages, setPages] = useState<PageMeta[]>([]);
  const [mediaItems, setMediaItems] = useState<MediaAsset[]>([]);
  const [currentSlug, setCurrentSlug] = useState<string>("/");
  const [pageId, setPageId] = useState<number | null>(null);
  const [title, setTitle] = useState("Home");
  const [seoTitle, setSeoTitle] = useState("");
  const [metaDesc, setMetaDesc] = useState("");
  const [ogImageUrl, setOgImageUrl] = useState("");
  const [showInMenu, setShowInMenu] = useState(true);
  const [menuOrder, setMenuOrder] = useState(1);
  const [blocks, setBlocks] = useState<PageBlock[]>([]);
  const [versions, setVersions] = useState<Array<{ id: number; version_number: number; created_at: string }>>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [stats, setStats] = useState<LiveStats>({ total_orgs: 2, total_policies: 1, avg_score: 76 });
  const [notice, setNotice] = useState<string | null>(null);
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [mediaDeletingId, setMediaDeletingId] = useState<number | null>(null);

  const loadPagesList = async () => {
    const res = await api.get("/api/pages");
    setPages(res.data);
  };

  const loadMediaList = async () => {
    try {
      const res = await api.get("/api/media");
      setMediaItems(res.data);
    } catch {
      // Ignore if unavailable
    }
  };

  const handleDeleteMedia = async (asset: MediaAsset) => {
    const confirmed = window.confirm(
      `Remove "${asset.filename}" from the active Media Library? If saved revisions still use it, the image file will be retained for those revisions. Images used by current page content cannot be removed.`
    );
    if (!confirmed) return;

    setMediaDeletingId(asset.id);
    setNotice(null);

    try {
      const response = await api.delete(`/api/media/${asset.id}`);

      if (response.data?.archived) {
        setNotice(
          `Image "${asset.filename}" was removed from the active Media Library. It remains available to saved page revisions.`
        );
      } else {
        setNotice(`Media image "${asset.filename}" was permanently deleted.`);
      }
      await loadMediaList();
    } catch (err: unknown) {
      const data = (err as {
        response?: {
          data?: {
            error?: string;
            references?: Array<{
              page_title: string;
              slug: string;
              area: string;
              version_number?: number;
            }>;
          };
        };
      })?.response?.data;

      if (data?.references?.length) {
        const details = data.references.map((ref) =>
          `${ref.page_title} (${ref.slug}) — ${ref.area}${
            ref.version_number ? `, v${ref.version_number}` : ""
          }`
        );
        setNotice(`${data.error || "Image deletion blocked."} References: ${details.join("; ")}`);
      } else {
        setNotice(data?.error || "Could not delete this media image.");
      }
    } finally {
      setMediaDeletingId(null);
    }
  };

  const loadPage = async (slugToLoad: string) => {
    try {
      const res = await api.get("/api/pages/by-slug", { params: { slug: slugToLoad, preview: "1" } });
      setPageId(res.data.id);
      setCurrentSlug(res.data.slug);
      setTitle(res.data.title);
      setSeoTitle(res.data.seo_title || "");
      setMetaDesc(res.data.meta_description || "");
      setOgImageUrl(res.data.og_image_url || "");
      setShowInMenu(Boolean(res.data.show_in_menu));
      setMenuOrder(res.data.menu_order || 0);
      setBlocks(res.data.draft_blocks || res.data.blocks || []);
      setVersions(res.data.versions || []);
      setSelectedBlockId(null);
    } catch {
      setPageId(null);
      setOgImageUrl("");
      setBlocks([]);
      setVersions([]);
    }
  };

  useEffect(() => {
    loadPagesList();
    loadMediaList();
    const requestedSlug = new URLSearchParams(window.location.search).get("slug") || "/";
    loadPage(requestedSlug);
    api.get("/api/pages/stats").then((r) => setStats(r.data)).catch(() => {});
  }, []);

  const addBlock = (type: string) => {
    const tpl = BLOCK_LIBRARY.find((b) => b.type === type);
    if (!tpl) return;
    const newBlock: PageBlock = {
      id: `blk-${Date.now()}`,
      type,
      props: JSON.parse(JSON.stringify(tpl.defaultProps)),
    };
    setBlocks((prev) => [...prev, newBlock]);
    setSelectedBlockId(newBlock.id);
  };

  const moveBlock = (idx: number, dir: -1 | 1) => {
    const next = [...blocks];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setBlocks(next);
  };

  const duplicateBlock = (idx: number) => {
    const clone = JSON.parse(JSON.stringify(blocks[idx]));
    clone.id = `blk-${Date.now()}`;
    const next = [...blocks];
    next.splice(idx + 1, 0, clone);
    setBlocks(next);
  };

  const deleteBlock = (id: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== id));
    if (selectedBlockId === id) setSelectedBlockId(null);
  };

  const savePage = async (publish: boolean) => {
    const res = await api.post("/api/pages", {
      slug: currentSlug,
      title,
      seo_title: seoTitle || title,
      meta_description: metaDesc,
      og_image_url: ogImageUrl,
      show_in_menu: showInMenu,
      menu_order: menuOrder,
      blocks,
      publish,
    });
    setNotice(publish ? `Published ${res.data.slug} (v${res.data.version})` : `Saved draft for ${res.data.slug} (v${res.data.version})`);
    await loadPagesList();
    await loadPage(currentSlug);
  };

  const rollback = async (versionId: number) => {
    if (!pageId) return;
    const res = await api.post(`/api/pages/${pageId}/rollback`, { version_id: versionId });
    setBlocks(res.data.blocks);
    setNotice(`Rolled back to version ${res.data.rolled_back_to}`);
  };

  const selectedBlock = blocks.find((b) => b.id === selectedBlockId);

  const updateSelectedProp = (key: string, val: unknown) => {
    if (!selectedBlock) return;
    setBlocks((prev) =>
      prev.map((b) => (b.id === selectedBlock.id ? { ...b, props: { ...b.props, [key]: val } } : b))
    );
  };

  const handleAddGalleryImage = async (file: File | null) => {
    if (!file || !selectedBlock) return;
    setGalleryUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api.post("/api/media", fd);
      const currentImages: string[] = Array.isArray(selectedBlock.props.images) ? selectedBlock.props.images : [];
      updateSelectedProp("images", [...currentImages, res.data.secure_url]);
      await loadMediaList();
    } finally {
      setGalleryUploading(false);
    }
  };

  return (
    <WorkspaceLayout
      breadcrumb="MCDE Administration / No-Code Page Builder"
      title="Public Portal Page Builder"
      action={
        <div className="flex items-center gap-2">
          <button
            onClick={() => setViewport(viewport === "desktop" ? "mobile" : "desktop")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D9EAE0] bg-white px-3 py-2 text-xs font-semibold text-[#0A2E1A]"
          >
            {viewport === "desktop" ? <Monitor className="h-3.5 w-3.5" /> : <Smartphone className="h-3.5 w-3.5" />}
            <span>{viewport === "desktop" ? "Desktop" : "Mobile"}</span>
          </button>
          <button
            onClick={() => savePage(false)}
            className="rounded-lg border border-[#008751] bg-white px-3.5 py-2 text-xs font-semibold text-[#008751]"
          >
            Save Draft
          </button>
          <button
            onClick={() => savePage(true)}
            className="rounded-lg bg-[#008751] px-4 py-2 text-xs font-semibold text-white hover:bg-[#006B40]"
          >
            Publish Live
          </button>
        </div>
      }
    >
      {notice && <div className="mb-4 rounded-lg border border-[#008751]/40 bg-white px-4 py-2.5 text-xs text-[#008751]">{notice}</div>}

      {/* Top Page Selector & Templates */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D9EAE0] bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          {pages.map((pg) => (
            <button
              key={pg.slug}
              onClick={() => loadPage(pg.slug)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                currentSlug === pg.slug ? "bg-[#008751] text-white" : "bg-[#F8FFF9] text-[#0A2E1A] hover:bg-[#E6F2EB]"
              }`}
            >
              {pg.title} ({pg.slug})
            </button>
          ))}
          <button
            onClick={() => {
              const slugInput = window.prompt("New page slug (e.g. /for-schools):") || "/new-page";
              setCurrentSlug(slugInput.startsWith("/") ? slugInput : `/${slugInput}`);
              setTitle("New Compliance Page");
              setOgImageUrl("");
              setBlocks([]);
              setPageId(null);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D9EAE0] px-3 py-1.5 text-xs font-semibold text-[#008751]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Page</span>
          </button>
        </div>

        <select
          defaultValue=""
          onChange={(e) => {
            const tpl = EDO_TEMPLATES[e.target.value];
            if (tpl) {
              setBlocks(JSON.parse(JSON.stringify(tpl.blocks)));
              setNotice(`Applied template: ${e.target.value}`);
            }
          }}
          className="rounded-lg border border-[#D9EAE0] bg-white px-3 py-1.5 text-xs text-[#0A2E1A]"
        >
          <option value="" disabled>
            Load Edo Template...
          </option>
          {Object.keys(EDO_TEMPLATES).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>

      {/* 3-Panel Page Builder */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: 21 Blocks Library */}
        <aside className="lg:col-span-3 rounded-xl border border-[#D9EAE0] bg-white p-4 max-h-[75vh] overflow-y-auto">
          <h2 className="font-display text-xs font-semibold text-[#3B5E4A]">Blocks Library (21)</h2>
          <div className="mt-3 grid grid-cols-1 gap-1.5">
            {BLOCK_LIBRARY.map((b) => (
              <button
                key={b.type}
                onClick={() => addBlock(b.type)}
                className="flex items-center justify-between rounded-lg border border-[#D9EAE0] px-3 py-2 text-left text-xs font-medium text-[#0A2E1A] hover:border-[#008751] hover:bg-[#F8FFF9]"
              >
                <span>{b.label}</span>
                <Plus className="h-3.5 w-3.5 text-[#008751]" />
              </button>
            ))}
          </div>
        </aside>

        {/* Centre: Live Interactive Canvas */}
        <section className="lg:col-span-6 rounded-xl border border-[#D9EAE0] bg-[#F8FFF9] p-4 max-h-[75vh] overflow-y-auto">
          <div className={`mx-auto bg-white rounded-xl border border-[#D9EAE0] overflow-hidden ${viewport === "mobile" ? "max-w-[390px]" : "w-full"}`}>
            {blocks.length === 0 ? (
              <div className="p-12 text-center text-xs text-[#3B5E4A]">
                Click any block on the left to add it to this page.
              </div>
            ) : (
              blocks.map((block, idx) => (
                <div key={block.id} className="group relative border-b border-dashed border-[#D9EAE0] last:border-b-0">
                  <div className="flex items-center justify-end gap-1 bg-[#F8FFF9] px-3 py-1.5 text-[11px] text-[#3B5E4A]">
                    <span className="mr-auto font-mono font-semibold">{block.type}</span>
                    <button onClick={() => moveBlock(idx, -1)} className="p-1 hover:text-[#008751]" title="Move up"><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button onClick={() => moveBlock(idx, 1)} className="p-1 hover:text-[#008751]" title="Move down"><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button onClick={() => duplicateBlock(idx)} className="p-1 hover:text-[#008751]" title="Duplicate"><Copy className="h-3.5 w-3.5" /></button>
                    <button onClick={() => deleteBlock(block.id)} className="p-1 hover:text-[#E4002B]" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                  <BlockRenderer
                    block={block}
                    stats={stats}
                    editable
                    selected={selectedBlockId === block.id}
                    onSelect={() => setSelectedBlockId(block.id)}
                  />
                </div>
              ))
            )}
          </div>
        </section>

        {/* Right: Block Properties, Page SEO Settings & Revision History */}
        <aside className="lg:col-span-3 space-y-4 max-h-[75vh] overflow-y-auto">
          <div className="rounded-xl border border-[#D9EAE0] bg-white p-4">
            <h2 className="font-display text-xs font-semibold text-[#3B5E4A]">
              {selectedBlock ? `Edit Block: ${selectedBlock.type}` : "Page Settings & SEO"}
            </h2>

            {selectedBlock ? (
              <div className="mt-3 space-y-3">
                {Object.entries(selectedBlock.props).map(([k, val]) => {
                  if (k === "imageUrl" || k.toLowerCase().includes("imageurl")) {
                    return (
                      <LocalImageField
                        key={k}
                        label={selectedBlock.type === "hero_banner" ? "Hero Image" : "Section Image"}
                        value={typeof val === "string" ? val : ""}
                        mediaItems={mediaItems}
                        onChange={(nextUrl) => updateSelectedProp(k, nextUrl)}
                        onUploaded={loadMediaList}
                      />
                    );
                  }
                  if (typeof val === "string") {
                    return (
                      <div key={k}>
                        <label className="block text-[11px] font-medium text-[#3B5E4A]">{k}</label>
                        {val.length > 70 ? (
                          <textarea
                            rows={3}
                            value={val}
                            onChange={(e) => updateSelectedProp(k, e.target.value)}
                            className="mt-1 w-full rounded border border-[#D9EAE0] px-2.5 py-1.5 text-xs"
                          />
                        ) : (
                          <input
                            value={val}
                            onChange={(e) => updateSelectedProp(k, e.target.value)}
                            className="mt-1 w-full rounded border border-[#D9EAE0] px-2.5 py-1.5 text-xs"
                          />
                        )}
                      </div>
                    );
                  }
                  return null;
                })}

                {selectedBlock.type === "three_col_features" && Array.isArray(selectedBlock.props.items) && (
                  <div className="space-y-3 border-t border-[#D9EAE0] pt-3">
                    <p className="text-[11px] font-semibold text-[#3B5E4A]">Feature Cards</p>
                    {(selectedBlock.props.items as Array<{ title: string; desc: string; link?: string; imageUrl?: string }>).map(
                      (item, idx) => (
                        <div key={idx} className="space-y-2 rounded-lg border border-[#D9EAE0] p-2.5">
                          <p className="text-[11px] font-semibold text-[#0A2E1A]">Card {idx + 1}</p>
                          <input
                            value={item.title || ""}
                            onChange={(e) => {
                              const next = [...selectedBlock.props.items];
                              next[idx] = { ...next[idx], title: e.target.value };
                              updateSelectedProp("items", next);
                            }}
                            placeholder="Card Title"
                            className="w-full rounded border border-[#D9EAE0] px-2 py-1 text-xs"
                          />
                          <textarea
                            rows={2}
                            value={item.desc || ""}
                            onChange={(e) => {
                              const next = [...selectedBlock.props.items];
                              next[idx] = { ...next[idx], desc: e.target.value };
                              updateSelectedProp("items", next);
                            }}
                            placeholder="Card Description"
                            className="w-full rounded border border-[#D9EAE0] px-2 py-1 text-xs"
                          />
                          <LocalImageField
                            label={`Card ${idx + 1} Image`}
                            value={item.imageUrl || ""}
                            mediaItems={mediaItems}
                            onChange={(nextUrl) => {
                              const next = [...selectedBlock.props.items];
                              next[idx] = { ...next[idx], imageUrl: nextUrl };
                              updateSelectedProp("items", next);
                            }}
                            onUploaded={loadMediaList}
                          />
                        </div>
                      )
                    )}
                  </div>
                )}

                {selectedBlock.type === "image_gallery" && (
                  <div className="space-y-3 border-t border-[#D9EAE0] pt-3">
                    <p className="text-[11px] font-semibold text-[#3B5E4A]">Gallery Images</p>
                    {(Array.isArray(selectedBlock.props.images) ? (selectedBlock.props.images as string[]) : []).map(
                      (imgUrl, idx) => (
                        <LocalImageField
                          key={idx}
                          label={`Gallery Image ${idx + 1}`}
                          value={imgUrl}
                          mediaItems={mediaItems}
                          onChange={(nextUrl) => {
                            const current = [...(selectedBlock.props.images as string[])];
                            if (!nextUrl) {
                              current.splice(idx, 1);
                            } else {
                              current[idx] = nextUrl;
                            }
                            updateSelectedProp("images", current);
                          }}
                          onUploaded={loadMediaList}
                        />
                      )
                    )}
                    <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#008751] bg-[#F8FFF9] px-3 py-2 text-xs font-semibold text-[#008751] hover:bg-[#E6F2EB]">
                      <Plus className="h-3.5 w-3.5" />
                      <span>{galleryUploading ? "Uploading..." : "Add Gallery Image from Device"}</span>
                      <input
                        type="file"
                        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                        className="sr-only"
                        disabled={galleryUploading}
                        onChange={(e) => {
                          const f = e.target.files?.[0] || null;
                          e.target.value = "";
                          void handleAddGalleryImage(f);
                        }}
                      />
                    </label>
                  </div>
                )}

                <button
                  onClick={() => setSelectedBlockId(null)}
                  className="w-full rounded-lg border border-[#D9EAE0] py-1.5 text-xs font-medium text-[#0A2E1A]"
                >
                  Done Editing Block
                </button>
              </div>
            ) : (
              <div className="mt-3 space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-[#3B5E4A]">Page Title</label>
                  <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded border border-[#D9EAE0] px-2.5 py-1.5" />
                </div>
                <div>
                  <label className="block font-medium text-[#3B5E4A]">Slug</label>
                  <input value={currentSlug} onChange={(e) => setCurrentSlug(e.target.value)} className="mt-1 w-full rounded border border-[#D9EAE0] px-2.5 py-1.5 font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-[#3B5E4A]">SEO Title</label>
                  <input value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} className="mt-1 w-full rounded border border-[#D9EAE0] px-2.5 py-1.5" />
                </div>
                <div>
                  <label className="block font-medium text-[#3B5E4A]">Meta Description</label>
                  <textarea rows={2} value={metaDesc} onChange={(e) => setMetaDesc(e.target.value)} className="mt-1 w-full rounded border border-[#D9EAE0] px-2.5 py-1.5" />
                </div>
                <LocalImageField
                  label="Social Share (OG) Image"
                  value={ogImageUrl}
                  mediaItems={mediaItems}
                  onChange={setOgImageUrl}
                  onUploaded={loadMediaList}
                />
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={showInMenu} onChange={(e) => setShowInMenu(e.target.checked)} className="accent-[#008751]" />
                  <span>Show in Public Navigation</span>
                </label>
              </div>
            )}
          </div>

          {versions.length > 0 && (
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-4">
              <h3 className="font-display text-xs font-semibold text-[#3B5E4A]">Revision History</h3>
              <div className="mt-2 space-y-2">
                {versions.map((v) => (
                  <div key={v.id} className="flex items-center justify-between text-xs">
                    <span className="font-mono">v{v.version_number}</span>
                    <button onClick={() => rollback(v.id)} className="inline-flex items-center gap-1 text-[#008751] hover:underline">
                      <RotateCcw className="h-3 w-3" />
                      <span>Rollback</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
      <section className="mt-5 rounded-xl border border-[#D9EAE0] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#0A2E1A]">Media Library</h2>
            <p className="mt-1 text-xs text-[#3B5E4A]">
              Uploaded images available for page content and social sharing.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadMediaList()}
            className="rounded-lg border border-[#D9EAE0] px-3 py-2 text-xs font-semibold text-[#008751] hover:bg-[#F8FFF9]"
          >
            Refresh Library
          </button>
        </div>

        {mediaItems.length === 0 ? (
          <p className="mt-4 rounded-lg bg-[#F8FFF9] p-4 text-xs text-[#3B5E4A]">
            No uploaded media images are currently available.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {mediaItems.map((asset) => (
              <div key={asset.id} className="overflow-hidden rounded-lg border border-[#D9EAE0]">
                <div className="aspect-video bg-[#F8FFF9]">
                  <img
                    src={asset.secure_url}
                    alt={asset.filename}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="space-y-2 p-3">
                  <p className="break-all text-xs font-semibold text-[#0A2E1A]">{asset.filename}</p>
                  <p className="text-[10px] text-[#3B5E4A]">
                    {asset.mime_type} · {(asset.size_bytes / 1024).toFixed(1)} KB
                  </p>
                  <button
                    type="button"
                    disabled={mediaDeletingId === asset.id}
                    onClick={() => void handleDeleteMedia(asset)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4002B]/30 px-3 py-1.5 text-[11px] font-semibold text-[#C00024] hover:bg-[#FFF5F6] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {mediaDeletingId === asset.id ? "Deleting..." : "Delete Image"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </WorkspaceLayout>
  );
}
