"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { storeHtml } from "@/lib/storage";

interface PageMeta {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

type Phase = "idle" | "html" | "images";

export default function Home() {
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [streamedHtml, setStreamedHtml] = useState("");
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [imageProgress, setImageProgress] = useState({ done: 0, total: 0 });
  const [publishedPages, setPublishedPages] = useState<PageMeta[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);
  const router = useRouter();

  useEffect(() => {
    fetch("/api/publish")
      .then((res) => res.json())
      .then((data) => setPublishedPages(data.pages || []))
      .catch(() => {});
  }, []);

  const handleGenerate = useCallback(async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError("");
    setStreamedHtml("");
    setProgress(0);
    setPhase("html");
    setImageProgress({ done: 0, total: 0 });

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      // Phase 1: Stream HTML from Gemini
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: prompt.trim() }),
        signal: abortController.signal,
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Generation failed");
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error("No response body");

      const decoder = new TextDecoder();
      let fullHtml = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        fullHtml += chunk;
        setStreamedHtml(fullHtml);
        setProgress(fullHtml.length);
      }

      // Strip markdown code fences if present
      fullHtml = fullHtml.trim();
      fullHtml = fullHtml
        .replace(/^```\w*\s*\n?/, "")
        .replace(/\n?\s*```\s*$/, "")
        .trim();

      // Phase 2: Extract image prompts and generate real images
      const imgPromptRegex = /data-img-prompt="([^"]+)"/g;
      const prompts: { id: string; prompt: string }[] = [];
      let match;
      while ((match = imgPromptRegex.exec(fullHtml)) !== null) {
        prompts.push({ id: `img-${prompts.length}`, prompt: match[1] });
      }

      if (prompts.length > 0) {
        setPhase("images");
        setImageProgress({ done: 0, total: prompts.length });

        const imgRes = await fetch("/api/generate-images", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompts }),
          signal: abortController.signal,
        });

        if (!imgRes.ok) {
          console.error("Image generation failed, proceeding with placeholders");
        } else {
          const { images } = await imgRes.json();

          // Build a map from prompt text to data URL
          const promptToUrl = new Map<string, string>();
          let completed = 0;
          for (const img of images) {
            completed++;
            setImageProgress({ done: completed, total: prompts.length });
            if (img.dataUrl) {
              const originalPrompt = prompts.find((p) => p.id === img.id);
              if (originalPrompt) {
                promptToUrl.set(originalPrompt.prompt, img.dataUrl);
              }
            }
          }

          // Replace placeholder SVG src with real image data URLs
          for (const [imgPrompt, dataUrl] of promptToUrl) {
            const escapedPrompt = imgPrompt.replace(
              /[.*+?^${}()|[\]\\]/g,
              "\\$&"
            );
            const srcRegex = new RegExp(
              `(data-img-prompt="${escapedPrompt}"[^>]*?)src="[^"]*"`,
              "g"
            );
            fullHtml = fullHtml.replace(srcRegex, `$1src="${dataUrl}"`);
          }
        }
      }

      await storeHtml(fullHtml);
      router.push("/editor");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("Generation cancelled");
      } else {
        setError(err instanceof Error ? err.message : "Something went wrong");
      }
    } finally {
      setLoading(false);
      setPhase("idle");
      abortControllerRef.current = null;
    }
  }, [prompt, router]);

  const handleCancel = () => {
    abortControllerRef.current?.abort();
  };

  const statusText =
    phase === "html"
      ? `Building your page... (${Math.round(progress / 1000)}k chars)`
      : phase === "images"
        ? `Generating images... (${imageProgress.done}/${imageProgress.total})`
        : "";

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 relative overflow-hidden">
      {/* Background gradient blobs */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 -left-32 w-96 h-96 bg-indigo-500/20 rounded-full blur-[120px]" />
        <div className="absolute bottom-1/4 -right-32 w-96 h-96 bg-purple-500/20 rounded-full blur-[120px]" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-blue-500/10 rounded-full blur-[150px]" />
      </div>

      <div className="relative z-10 w-full max-w-2xl text-center">
        <div className="mb-12">
          <h1 className="text-5xl md:text-6xl font-bold tracking-tight mb-4">
            <span className="bg-gradient-to-r from-indigo-400 via-purple-400 to-pink-400 bg-clip-text text-transparent">
              PageCraft
            </span>
          </h1>
          <p className="text-lg text-zinc-400 max-w-md mx-auto">
            Describe your business. Get a stunning landing page in seconds.
          </p>
        </div>

        <div className="bg-zinc-900/80 backdrop-blur-xl border border-zinc-800 rounded-2xl p-6 shadow-2xl">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. Premium artisanal coffee brand called LUMA, modern & minimal..."
            className="w-full bg-transparent text-white placeholder-zinc-500 text-lg resize-none outline-none min-h-[120px] mb-4"
            disabled={loading}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                handleGenerate();
              }
            }}
          />

          {error && (
            <div className="mb-4 text-red-400 text-sm bg-red-950/30 border border-red-900/50 rounded-lg px-4 py-2">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-600">Ctrl+Enter to generate</span>
            <div className="flex gap-2">
              {loading && (
                <button
                  onClick={handleCancel}
                  className="text-zinc-400 hover:text-white px-4 py-3 rounded-xl font-medium text-sm transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                onClick={handleGenerate}
                disabled={loading || !prompt.trim()}
                className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-white px-8 py-3 rounded-xl font-medium text-sm transition-all duration-200 flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
              >
                {loading ? (
                  <>
                    <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    {phase === "images" ? "Images..." : "Generating..."}
                  </>
                ) : (
                  <>
                    Generate Page
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                    </svg>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Live streaming preview */}
        {loading && streamedHtml && (
          <div className="mt-8 bg-zinc-900/80 backdrop-blur-xl border border-zinc-800 rounded-2xl p-4 shadow-2xl text-left">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs text-zinc-400 font-mono">
                {statusText}
              </span>
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
                <span className="text-xs text-green-400">
                  {phase === "images" ? "Generating images" : "Streaming from Gemini"}
                </span>
              </div>
            </div>
            {phase === "images" ? (
              <div className="px-3 py-6">
                <div className="w-full bg-zinc-800 rounded-full h-2 mb-3">
                  <div
                    className="bg-indigo-500 h-2 rounded-full transition-all duration-500"
                    style={{
                      width: `${imageProgress.total > 0 ? (imageProgress.done / imageProgress.total) * 100 : 0}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-zinc-500 text-center">
                  {imageProgress.done}/{imageProgress.total} images generated
                </p>
              </div>
            ) : (
              <div className="max-h-[300px] overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950">
                <pre className="text-xs text-zinc-500 p-3 font-mono whitespace-pre-wrap break-all">
                  {streamedHtml.slice(-2000)}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Initial loading shimmer */}
        {loading && !streamedHtml && (
          <div className="mt-8 space-y-3">
            <div className="shimmer h-4 w-3/4 mx-auto rounded-full" />
            <div className="shimmer h-4 w-1/2 mx-auto rounded-full" />
            <p className="text-zinc-500 text-sm mt-4">
              Gemini is thinking about your page design...
            </p>
          </div>
        )}

        {/* Example prompts */}
        {!loading && (
          <div className="mt-8">
            <p className="text-xs text-zinc-600 mb-3">Try these</p>
            <div className="flex flex-wrap justify-center gap-2">
              {[
                "Premium coffee subscription service",
                "AI fitness coaching app",
                "Luxury candle brand",
                "SaaS project management tool",
              ].map((example) => (
                <button
                  key={example}
                  onClick={() => setPrompt(example)}
                  className="text-xs text-zinc-400 bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-full hover:border-zinc-600 hover:text-zinc-300 transition-colors cursor-pointer"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* My Pages */}
        {!loading && publishedPages.length > 0 && (
          <div className="mt-16 w-full">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-medium text-zinc-400">My Pages</h2>
              <span className="text-xs text-zinc-600">{publishedPages.length} published</span>
            </div>
            <div className="grid gap-3">
              {publishedPages.map((page) => (
                <div
                  key={page.id}
                  className="bg-zinc-900/80 border border-zinc-800 rounded-xl p-4 flex items-center justify-between hover:border-zinc-700 transition-colors group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500/20 to-purple-500/20 border border-zinc-700 flex items-center justify-center shrink-0">
                      <svg className="w-4 h-4 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm text-white truncate">{page.title}</p>
                      <p className="text-xs text-zinc-600">
                        {new Date(page.updatedAt).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <a
                      href={`/published/${page.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors"
                      title="View"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                    </a>
                    <button
                      onClick={async () => {
                        const res = await fetch(`/api/pages/${page.id}`);
                        if (!res.ok) return;
                        const html = await res.text();
                        await storeHtml(html);
                        router.push("/editor");
                      }}
                      className="p-2 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
                      title="Edit"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                      </svg>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
