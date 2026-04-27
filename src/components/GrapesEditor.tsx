"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import grapesjs, { Editor } from "grapesjs";
import "grapesjs/dist/css/grapes.min.css";
import { storeHtml } from "@/lib/storage";

interface GrapesEditorProps {
  initialHtml: string;
}

export default function GrapesEditor({ initialHtml }: GrapesEditorProps) {
  const editorRef = useRef<Editor | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"preview" | "edit">("preview");
  const [showFullPreview, setShowFullPreview] = useState(false);
  const [currentHtml, setCurrentHtml] = useState(initialHtml);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Publish state
  const [publishStatus, setPublishStatus] = useState<"idle" | "publishing" | "published">("idle");
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);

  // AI Edit state
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiPhase, setAiPhase] = useState<"idle" | "editing" | "images">("idle");
  const [aiProgress, setAiProgress] = useState("");
  const aiAbortRef = useRef<AbortController | null>(null);

  // Initialize GrapesJS when switching to edit mode
  useEffect(() => {
    if (mode !== "edit" || !containerRef.current || editorRef.current) return;

    const parser = new DOMParser();
    const doc = parser.parseFromString(currentHtml, "text/html");
    const bodyContent = doc.body.innerHTML;

    const styles: string[] = [];
    doc.querySelectorAll("style").forEach((s) => styles.push(s.textContent || ""));
    const cssString = styles.join("\n");

    const externalStyles: string[] = [];
    doc.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
      const href = link.getAttribute("href");
      if (href) externalStyles.push(href);
    });

    const externalScripts: string[] = [];
    doc.querySelectorAll("script[src]").forEach((script) => {
      const src = script.getAttribute("src");
      // Skip AOS JS in edit mode — animations hide elements
      if (src && !src.includes("aos")) externalScripts.push(src);
    });

    const inlineScripts: string[] = [];
    doc.querySelectorAll("script:not([src])").forEach((script) => {
      const text = script.textContent || "";
      if (text.trim()) inlineScripts.push(text);
    });

    const fontLinks: string[] = [];
    doc.querySelectorAll('link[href*="fonts.googleapis.com"]').forEach((link) => {
      const href = link.getAttribute("href");
      if (href) fontLinks.push(href);
    });

    const editor = grapesjs.init({
      container: containerRef.current,
      height: "100%",
      width: "auto",
      fromElement: false,
      storageManager: false,
      panels: { defaults: [] },
      canvas: {
        styles: [...fontLinks, ...externalStyles],
        scripts: externalScripts,
      },
      deviceManager: {
        devices: [
          { name: "Desktop", width: "" },
          { name: "Tablet", width: "768px", widthMedia: "992px" },
          { name: "Mobile", width: "375px", widthMedia: "480px" },
        ],
      },
    });

    editor.setComponents(bodyContent);
    editor.setStyle(cssString);

    editor.on("component:update", () => setHasUnsavedChanges(true));
    editor.on("component:add", () => setHasUnsavedChanges(true));
    editor.on("component:remove", () => setHasUnsavedChanges(true));
    editor.on("style:change", () => setHasUnsavedChanges(true));

    editor.on("canvas:frame:load", ({ window: frameWindow }: { window: Window }) => {
      const frameDoc = frameWindow.document;

      const preconnect1 = frameDoc.createElement("link");
      preconnect1.rel = "preconnect";
      preconnect1.href = "https://fonts.googleapis.com";
      frameDoc.head.appendChild(preconnect1);

      const preconnect2 = frameDoc.createElement("link");
      preconnect2.rel = "preconnect";
      preconnect2.href = "https://fonts.gstatic.com";
      preconnect2.crossOrigin = "";
      frameDoc.head.appendChild(preconnect2);

      fontLinks.forEach((href) => {
        const link = frameDoc.createElement("link");
        link.rel = "stylesheet";
        link.href = href;
        frameDoc.head.appendChild(link);
      });

      const styleEl = frameDoc.createElement("style");
      styleEl.textContent = cssString;
      frameDoc.head.appendChild(styleEl);

      // In edit mode: disable AOS animations so all elements are visible
      const aosOverride = frameDoc.createElement("style");
      aosOverride.textContent = `
        [data-aos] {
          opacity: 1 !important;
          transform: none !important;
          transition: none !important;
        }
      `;
      frameDoc.head.appendChild(aosOverride);

      const twScript = frameDoc.createElement("script");
      twScript.src = "https://cdn.tailwindcss.com";
      twScript.onload = () => {
        // Load inline scripts EXCEPT AOS.init — skip it in edit mode
        inlineScripts.forEach((scriptText) => {
          if (scriptText.includes("AOS.init")) return;
          const scriptEl = frameDoc.createElement("script");
          scriptEl.textContent = scriptText;
          frameDoc.head.appendChild(scriptEl);
        });
      };
      frameDoc.head.appendChild(twScript);
    });

    editorRef.current = editor;

    return () => {
      editor.destroy();
      editorRef.current = null;
    };
  }, [mode, currentHtml]);

  const getFullHtml = useCallback(() => {
    if (mode === "edit" && editorRef.current) {
      const editor = editorRef.current;
      const html = editor.getHtml();
      const css = editor.getCss();
      const parser = new DOMParser();
      const originalDoc = parser.parseFromString(currentHtml, "text/html");
      const headContent = originalDoc.head.innerHTML;

      return `<!DOCTYPE html>
<html lang="en" class="scroll-smooth">
<head>
${headContent}
<style>
${css}
</style>
</head>
<body>
${html}
</body>
</html>`;
    }
    return currentHtml;
  }, [mode, currentHtml]);

  const handleSave = useCallback(async () => {
    setSaveStatus("saving");
    const fullHtml = getFullHtml();
    setCurrentHtml(fullHtml);
    await storeHtml(fullHtml);
    setHasUnsavedChanges(false);
    setSaveStatus("saved");
    setTimeout(() => setSaveStatus("idle"), 2000);
  }, [getFullHtml]);

  const handleModeSwitch = useCallback((newMode: "preview" | "edit") => {
    if (mode === "edit" && newMode === "preview" && editorRef.current) {
      const fullHtml = getFullHtml();
      setCurrentHtml(fullHtml);
      editorRef.current.destroy();
      editorRef.current = null;
    }
    setMode(newMode);
  }, [mode, getFullHtml]);

  const handleDownload = () => {
    const fullHtml = getFullHtml();
    const blob = new Blob([fullHtml], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "landing-page.html";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePublish = useCallback(async () => {
    setPublishStatus("publishing");
    try {
      const fullHtml = getFullHtml();
      const res = await fetch("/api/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html: fullHtml }),
      });
      if (!res.ok) throw new Error("Publish failed");
      const { url } = await res.json();
      setPublishedUrl(url);
      setPublishStatus("published");
    } catch {
      setPublishStatus("idle");
    }
  }, [getFullHtml]);

  // Find placeholder images that need generation (have SVG placeholder src)
  const findPlaceholderImages = (html: string) => {
    const imgPromptRegex = /data-img-prompt="([^"]+)"/g;
    const prompts: { id: string; prompt: string }[] = [];
    let match;
    while ((match = imgPromptRegex.exec(html)) !== null) {
      // Check if this image still has a placeholder SVG src
      const promptText = match[1];
      const escapedPrompt = promptText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const hasPlaceholder = new RegExp(
        `data-img-prompt="${escapedPrompt}"[^>]*src="data:image/svg\\+xml`
      ).test(html);
      if (hasPlaceholder) {
        prompts.push({ id: `img-${prompts.length}`, prompt: promptText });
      }
    }
    return prompts;
  };

  // Generate images and replace placeholders
  const generateAndReplaceImages = async (
    html: string,
    signal: AbortSignal
  ): Promise<string> => {
    const prompts = findPlaceholderImages(html);
    if (prompts.length === 0) return html;

    setAiPhase("images");
    setAiProgress(`Generating images... (0/${prompts.length})`);

    const imgRes = await fetch("/api/generate-images", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompts }),
      signal,
    });

    if (!imgRes.ok) return html;

    const { images } = await imgRes.json();

    let updatedHtml = html;
    let completed = 0;
    for (const img of images) {
      completed++;
      setAiProgress(`Generating images... (${completed}/${prompts.length})`);
      if (img.dataUrl) {
        const originalPrompt = prompts.find((p) => p.id === img.id);
        if (originalPrompt) {
          const escapedPrompt = originalPrompt.prompt.replace(
            /[.*+?^${}()|[\]\\]/g,
            "\\$&"
          );
          const srcRegex = new RegExp(
            `(data-img-prompt="${escapedPrompt}"[^>]*?)src="[^"]*"`,
            "g"
          );
          updatedHtml = updatedHtml.replace(srcRegex, `$1src="${img.dataUrl}"`);
        }
      }
    }

    return updatedHtml;
  };

  // AI Edit handler
  const handleAiEdit = useCallback(async () => {
    if (!aiPrompt.trim() || aiLoading) return;

    setAiLoading(true);
    setAiPhase("editing");
    setAiProgress("Editing your page...");

    const abortController = new AbortController();
    aiAbortRef.current = abortController;

    try {
      // Get the latest HTML
      const sourceHtml = getFullHtml();

      // Stream the edited HTML
      const res = await fetch("/api/edit-page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html: sourceHtml, instruction: aiPrompt.trim() }),
        signal: abortController.signal,
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Edit failed");
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error("No response body");

      const decoder = new TextDecoder();
      let editedHtml = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        editedHtml += decoder.decode(value, { stream: true });
        const chars = Math.round(editedHtml.length / 1000);
        setAiProgress(`Editing your page... (${chars}k chars)`);
      }

      // Strip code fences
      editedHtml = editedHtml.trim();
      editedHtml = editedHtml
        .replace(/^```\w*\s*\n?/, "")
        .replace(/\n?\s*```\s*$/, "")
        .trim();

      // Generate images for any new placeholders
      editedHtml = await generateAndReplaceImages(
        editedHtml,
        abortController.signal
      );

      // Apply the edited HTML
      if (mode === "edit" && editorRef.current) {
        editorRef.current.destroy();
        editorRef.current = null;
      }
      setCurrentHtml(editedHtml);
      await storeHtml(editedHtml);
      setHasUnsavedChanges(false);
      setAiPrompt("");

      // If in edit mode, it will re-init with new HTML via the useEffect
      // If in preview, the iframe will update via currentHtml
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setAiProgress("Cancelled");
      } else {
        setAiProgress(
          `Error: ${err instanceof Error ? err.message : "Something went wrong"}`
        );
      }
    } finally {
      setAiLoading(false);
      setAiPhase("idle");
      aiAbortRef.current = null;
    }
  }, [aiPrompt, aiLoading, getFullHtml, mode]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        handleSave();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setShowAiPanel((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleSave]);

  return (
    <div className="h-screen flex flex-col bg-zinc-950">
      {/* Toolbar */}
      <div className="h-14 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-4">
          <a
            href="/"
            className="text-lg font-bold bg-gradient-to-r from-indigo-400 to-purple-400 bg-clip-text text-transparent"
          >
            PageCraft
          </a>
          <div className="h-6 w-px bg-zinc-700" />

          <div className="flex bg-zinc-800 rounded-lg p-0.5">
            <button
              onClick={() => handleModeSwitch("preview")}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                mode === "preview"
                  ? "bg-zinc-700 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              Preview
            </button>
            <button
              onClick={() => handleModeSwitch("edit")}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                mode === "edit"
                  ? "bg-zinc-700 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              Edit
            </button>
          </div>

          {mode === "edit" && (
            <>
              <div className="h-6 w-px bg-zinc-700" />
              <div className="flex gap-1">
                <button
                  onClick={() => editorRef.current?.setDevice("Desktop")}
                  className="p-2 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
                  title="Desktop"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                </button>
                <button
                  onClick={() => editorRef.current?.setDevice("Tablet")}
                  className="p-2 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
                  title="Tablet"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 18h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                  </svg>
                </button>
                <button
                  onClick={() => editorRef.current?.setDevice("Mobile")}
                  className="p-2 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
                  title="Mobile"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" />
                  </svg>
                </button>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {mode === "edit" && (
            <>
              <button
                onClick={() => editorRef.current?.UndoManager.undo()}
                className="p-2 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Undo"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 10h10a5 5 0 015 5v2M3 10l4-4M3 10l4 4" />
                </svg>
              </button>
              <button
                onClick={() => editorRef.current?.UndoManager.redo()}
                className="p-2 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Redo"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 10H11a5 5 0 00-5 5v2M21 10l-4-4M21 10l-4 4" />
                </svg>
              </button>
              <div className="h-6 w-px bg-zinc-700" />
            </>
          )}

          {saveStatus === "saved" && (
            <span className="text-xs text-green-400 flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              Saved
            </span>
          )}

          {/* AI Edit toggle */}
          <button
            onClick={() => setShowAiPanel((prev) => !prev)}
            className={`px-4 py-2 text-sm rounded-lg font-medium transition-colors cursor-pointer flex items-center gap-2 ${
              showAiPanel
                ? "bg-purple-600 text-white"
                : "text-zinc-300 hover:text-white hover:bg-zinc-800"
            }`}
            title="AI Edit (Ctrl+K)"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.455 2.456L21.75 6l-1.036.259a3.375 3.375 0 00-2.455 2.456zM16.894 20.567L16.5 21.75l-.394-1.183a2.25 2.25 0 00-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 001.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 001.423 1.423l1.183.394-1.183.394a2.25 2.25 0 00-1.423 1.423z" />
            </svg>
            AI Edit
          </button>

          <button
            onClick={handleSave}
            disabled={saveStatus === "saving"}
            className={`px-4 py-2 text-sm rounded-lg font-medium transition-colors cursor-pointer flex items-center gap-2 ${
              hasUnsavedChanges
                ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                : "text-zinc-300 hover:text-white hover:bg-zinc-800"
            }`}
            title="Save (Ctrl+S)"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
            </svg>
            {saveStatus === "saving" ? "Saving..." : "Save"}
          </button>

          <button
            onClick={() => setShowFullPreview(true)}
            className="px-4 py-2 text-sm text-zinc-300 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
            </svg>
            Open Full Page
          </button>

          <button
            onClick={handleDownload}
            className="bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            Download
          </button>

          <button
            onClick={handlePublish}
            disabled={publishStatus === "publishing"}
            className="bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-800 text-white px-5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3l14 9-14 9V3z" />
            </svg>
            {publishStatus === "publishing" ? "Publishing..." : "Publish"}
          </button>
        </div>
      </div>

      {/* Published URL banner */}
      {publishStatus === "published" && publishedUrl && (
        <div className="h-10 bg-emerald-950/80 border-b border-emerald-800 flex items-center justify-center gap-3 px-4 shrink-0">
          <svg className="w-4 h-4 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
          <span className="text-sm text-emerald-300">Published!</span>
          <a
            href={publishedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-emerald-400 hover:text-emerald-300 underline underline-offset-2"
          >
            {window.location.origin}{publishedUrl}
          </a>
          <button
            onClick={() => {
              navigator.clipboard.writeText(window.location.origin + publishedUrl);
            }}
            className="text-xs text-emerald-500 hover:text-emerald-300 cursor-pointer ml-1"
            title="Copy URL"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
          </button>
          <button
            onClick={() => setPublishStatus("idle")}
            className="text-xs text-emerald-600 hover:text-emerald-400 cursor-pointer ml-auto"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Content area */}
      <div className="flex-1 relative overflow-hidden">
        {/* Preview mode */}
        {mode === "preview" && (
          <iframe
            srcDoc={currentHtml}
            className="w-full h-full border-0 bg-white"
            title="Page Preview"
          />
        )}

        {/* Edit mode - GrapesJS */}
        <div
          ref={containerRef}
          className={`w-full h-full ${mode === "edit" ? "block" : "hidden"}`}
        />

        {/* AI Edit Panel — floating bottom bar */}
        {showAiPanel && (
          <div className="absolute bottom-0 left-0 right-0 z-50">
            <div className="mx-auto max-w-3xl p-4">
              <div className="bg-zinc-900/95 backdrop-blur-xl border border-zinc-700 rounded-2xl shadow-2xl shadow-black/50 p-4">
                {/* Progress indicator */}
                {aiLoading && (
                  <div className="mb-3 flex items-center gap-3">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 bg-purple-400 rounded-full animate-pulse" />
                      <span className="text-xs text-purple-300">{aiProgress}</span>
                    </div>
                    {aiPhase === "images" && (
                      <div className="flex-1 bg-zinc-800 rounded-full h-1.5">
                        <div className="bg-purple-500 h-1.5 rounded-full transition-all duration-500 w-1/2" />
                      </div>
                    )}
                    <button
                      onClick={() => aiAbortRef.current?.abort()}
                      className="text-xs text-zinc-500 hover:text-zinc-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {/* Input */}
                <div className="flex items-end gap-3">
                  <div className="flex-1">
                    <textarea
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="Describe changes... e.g. &quot;Replace hero with a full-bleed image background&quot; or &quot;Add a pricing section with 3 tiers&quot;"
                      className="w-full bg-zinc-800/80 text-white placeholder-zinc-500 text-sm rounded-xl px-4 py-3 resize-none outline-none border border-zinc-700 focus:border-purple-500/50 transition-colors min-h-[48px] max-h-[120px]"
                      rows={1}
                      disabled={aiLoading}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleAiEdit();
                        }
                      }}
                      onInput={(e) => {
                        const target = e.target as HTMLTextAreaElement;
                        target.style.height = "48px";
                        target.style.height = Math.min(target.scrollHeight, 120) + "px";
                      }}
                    />
                  </div>
                  <button
                    onClick={handleAiEdit}
                    disabled={aiLoading || !aiPrompt.trim()}
                    className="bg-purple-600 hover:bg-purple-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-white px-5 py-3 rounded-xl text-sm font-medium transition-all cursor-pointer disabled:cursor-not-allowed flex items-center gap-2 shrink-0"
                  >
                    {aiLoading ? (
                      <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                    ) : (
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                      </svg>
                    )}
                    {aiLoading ? "Editing..." : "Apply"}
                  </button>
                </div>

                <div className="flex items-center justify-between mt-2">
                  <span className="text-[10px] text-zinc-600">
                    Enter to apply &middot; Shift+Enter for new line &middot; Ctrl+K to toggle
                  </span>
                  <button
                    onClick={() => setShowAiPanel(false)}
                    className="text-[10px] text-zinc-600 hover:text-zinc-400 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Full-screen preview modal */}
      {showFullPreview && (
        <div className="fixed inset-0 z-[9999] bg-black">
          <div className="absolute top-4 right-4 z-10">
            <button
              onClick={() => setShowFullPreview(false)}
              className="bg-zinc-800/90 hover:bg-zinc-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer flex items-center gap-2 backdrop-blur"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
              Close
            </button>
          </div>
          <iframe
            srcDoc={getFullHtml()}
            className="w-full h-full border-0"
            title="Full Page Preview"
          />
        </div>
      )}
    </div>
  );
}
