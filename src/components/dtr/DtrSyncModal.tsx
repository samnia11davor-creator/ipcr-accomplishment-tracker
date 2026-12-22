import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  ShieldCheck,
  CheckCircle2,
  Copy,
  Check,
  Building2,
  Calendar,
  ExternalLink,
  Sparkles,
  UploadCloud,
  Image as ImageIcon,
  Loader2,
  AlertCircle,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Badge } from '@/components/common/Badge';
import {
  parseNiaBiometricsText,
  DailyDtrSummary,
  saveDtrSummaries,
} from '@/lib/dtrParser';
import { extractBiometricTextFromImages, OcrProgressUpdate } from '@/lib/dtrOcr';
import { useApp } from '@/contexts/AppContext';

interface DtrSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSyncComplete?: (count: number) => void;
}

interface UploadedScreenshotItem {
  id: string;
  fileName: string;
  previewUrl: string;
  matchedCount?: number;
}

const SAMPLE_NIA_DTR_TEXT = `Success	11/17/2026 06:20:30 PM	0	SAM LESTER R. TAGUIBAO	176959	Bio1
Success	11/17/2026 12:37:03 PM	0	SAM LESTER R. TAGUIBAO	176959	Bio1
Success	11/17/2026 12:36:18 PM	0	SAM LESTER R. TAGUIBAO	176959	Bio1
Success	11/17/2026 08:28:17 AM	0	SAM LESTER R. TAGUIBAO	176959	Bio1
Success	11/16/2026 05:38:53 PM	0	SAM LESTER R. TAGUIBAO	176959	Bio1
Success	11/16/2026 12:33:36 PM	0	SAM LESTER R. TAGUIBAO	176959	Bio1
Success	11/13/2026 04:20:53 PM		Sam Lester Taguibao	176959	Web`;

export const DtrSyncModal: React.FC<DtrSyncModalProps> = ({
  isOpen,
  onClose,
  onSyncComplete,
}) => {
  const { activities, updateActivity } = useApp();

  const [rawInput, setRawInput] = useState<string>('');
  const [parsedSummaries, setParsedSummaries] = useState<DailyDtrSummary[]>([]);
  const [copiedBookmarklet, setCopiedBookmarklet] = useState(false);
  const [syncApplied, setSyncApplied] = useState(false);
  const [autoUpdateActivities, setAutoUpdateActivities] = useState(true);

  // Screenshot OCR state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isAnalyzingOcr, setIsAnalyzingOcr] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<OcrProgressUpdate | null>(null);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const [uploadedScreenshots, setUploadedScreenshots] = useState<UploadedScreenshotItem[]>([]);
  const uploadedScreenshotsRef = useRef<UploadedScreenshotItem[]>([]);
  uploadedScreenshotsRef.current = uploadedScreenshots;

  // Revoke object URLs only on unmount to keep active preview thumbnails intact
  useEffect(() => {
    return () => {
      uploadedScreenshotsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  if (!isOpen) return null;

  const handleParse = (text: string) => {
    setRawInput(text);
    const results = parseNiaBiometricsText(text);
    setParsedSummaries(results);
    setSyncApplied(false);
  };

  const handleLoadSample = () => {
    setOcrError(null);
    setOcrNotice(null);
    handleParse(SAMPLE_NIA_DTR_TEXT);
  };

  const processScreenshotFiles = async (fileList: FileList | File[]) => {
    const imageFiles = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      setOcrError('Please upload valid image files (PNG, JPG, WebP) of the biometric portal.');
      return;
    }

    setOcrError(null);
    setOcrNotice(null);
    setIsAnalyzingOcr(true);

    const newPreviews: UploadedScreenshotItem[] = imageFiles.map((file, idx) => ({
      id: `ss-${Date.now()}-${idx}`,
      fileName: file.name || `Screenshot ${idx + 1}.png`,
      previewUrl: URL.createObjectURL(file),
    }));
    setUploadedScreenshots((prev) => [...prev, ...newPreviews]);

    try {
      const result = await extractBiometricTextFromImages(imageFiles, (update) => {
        setOcrProgress(update);
      });

      const mergedText = [rawInput.trim(), result.combinedText.trim()]
        .filter(Boolean)
        .join('\n');

      handleParse(mergedText);

      const parsedFromNew = parseNiaBiometricsText(result.combinedText);
      if (result.matchedLines.length > 0 && parsedFromNew.length > 0) {
        setOcrNotice(
          `Extracted ${result.matchedLines.length} attendance row${
            result.matchedLines.length > 1 ? 's' : ''
          } across ${parsedFromNew.length} calendar day${
            parsedFromNew.length > 1 ? 's' : ''
          }. Review the table below and click Sync.`
        );
      } else {
        setOcrError(
          'OCR finished, but no clean date/time rows were auto-matched. Try cropping closer to the attendance table rows (with Date Time & Machine columns), check the text box below, or upload the screenshot in our chat.'
        );
      }
    } catch (err) {
      console.error('OCR screenshot analysis failed:', err);
      setOcrError(
        'Could not run browser OCR on this screenshot. Make sure you have an active internet connection for first-time OCR engine loading, or use Direct Copy & Paste.'
      );
    } finally {
      setIsAnalyzingOcr(false);
      setOcrProgress(null);
    }
  };

  const handleModalPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    const pastedImages: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) pastedImages.push(file);
      }
    }

    if (pastedImages.length > 0) {
      e.preventDefault();
      processScreenshotFiles(pastedImages);
    }
  };

  const handleClearScreenshots = () => {
    uploadedScreenshots.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setUploadedScreenshots([]);
    setOcrError(null);
    setOcrNotice(null);
    handleParse('');
  };

  const handleApplySync = () => {
    if (parsedSummaries.length === 0) return;

    // 1. Save DTR summaries to local storage
    saveDtrSummaries(parsedSummaries);

    // 2. Optionally update activity hours matching these dates
    if (autoUpdateActivities) {
      activities.forEach((act) => {
        const dtr = parsedSummaries.find((s) => s.date === act.activityDate);
        if (dtr && dtr.totalHours) {
          const dtrTag = `Biometric DTR: ${dtr.timeIn || '—'} to ${dtr.timeOut || '—'} (${dtr.primaryMachine})`;
          const hasDtrRemark = Boolean(act.remarks && act.remarks.includes('Biometric DTR'));
          if (act.timeSpentHours !== dtr.totalHours || !hasDtrRemark) {
            updateActivity({
              ...act,
              timeSpentHours: dtr.totalHours,
              remarks: hasDtrRemark
                ? act.remarks
                : act.remarks
                ? `${act.remarks} • ${dtrTag}`
                : `Biometric DTR Verified: ${dtr.timeIn || '—'} to ${dtr.timeOut || '—'} (${dtr.primaryMachine})`,
            });
          }
        }
      });
    }

    setSyncApplied(true);
    if (onSyncComplete) {
      onSyncComplete(parsedSummaries.length);
    }
  };

  // 1-Click Bookmarklet script
  const bookmarkletCode = `javascript:(function(){const rows=document.querySelectorAll("table tbody tr");let txt="";rows.forEach(r=>{const cols=Array.from(r.querySelectorAll("td")).map(td=>td.innerText.trim());if(cols.length>=4){txt+=cols.join("\\t")+"\\n";}});navigator.clipboard.writeText(txt).then(()=>{alert("Copied "+rows.length+" attendance punches to clipboard! Now switch to IPCR Tracker and paste.");}).catch(e=>{alert("Failed to copy: "+e);});})();`;

  const handleCopyBookmarklet = () => {
    navigator.clipboard.writeText(bookmarkletCode);
    setCopiedBookmarklet(true);
    setTimeout(() => setCopiedBookmarklet(false), 2500);
  };

  return (
    <div
      onPaste={handleModalPaste}
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl my-8 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-emerald-900 via-teal-900 to-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 backdrop-blur-sm border border-white/20 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold">
                  NIA Biometrics & DTR Sync Center
                </h2>
                <Badge variant="emerald" size="sm" className="bg-white/20 text-white border-white/30">
                  attendance.region11.nia.gov.ph
                </Badge>
              </div>
              <p className="text-xs text-emerald-200">
                Upload portal screenshots (Auto-OCR) or paste guard house (Bio1) & web attendance rows directly
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Portal Profile Banner */}
        <div className="bg-emerald-50 px-6 py-3 border-b border-emerald-100 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950 shrink-0">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              <strong>Target Employee:</strong> ENGR. SAM LESTER R. TAGUIBAO &nbsp;•&nbsp;{' '}
              <strong>Employee ID:</strong> <code className="bg-emerald-100 px-1.5 py-0.5 rounded font-mono font-bold">176959</code>
            </span>
          </div>

          <a
            href="https://attendance.region11.nia.gov.ph/Biometrics"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-emerald-800 hover:text-emerald-950 underline"
          >
            Open Office Biometrics Portal
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1 text-xs">
          {/* NEW Method 1: Upload / Paste Biometric Portal Screenshots (Auto-OCR) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) {
                processScreenshotFiles(e.dataTransfer.files);
              }
            }}
            className={`p-4 rounded-xl border-2 border-dashed transition-all ${
              isDragging
                ? 'border-emerald-500 bg-emerald-50/90 scale-[1.01]'
                : 'border-emerald-300 bg-gradient-to-br from-emerald-50/60 via-white to-sky-50/50'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <span className="font-bold text-emerald-950 flex items-center gap-2 text-xs">
                  <span className="w-5 h-5 rounded-full bg-emerald-700 text-white flex items-center justify-center text-[11px] shrink-0">
                    1
                  </span>
                  Upload or Paste Biometric Portal Screenshot(s) (Auto-Analyze)
                  <Badge variant="emerald" size="sm">New • Browser OCR</Badge>
                </span>
                <p className="text-slate-600 text-[11px] leading-relaxed">
                  Drop screenshot(s) of <code className="bg-slate-100 px-1 rounded">attendance.region11.nia.gov.ph</code> here, select image files, or press{' '}
                  <kbd className="bg-slate-200 px-1.5 py-0.5 rounded font-mono font-semibold">Ctrl+V</kbd> directly in this window.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      processScreenshotFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isAnalyzingOcr}
                  onClick={() => fileInputRef.current?.click()}
                  leftIcon={
                    isAnalyzingOcr ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <UploadCloud className="w-3.5 h-3.5" />
                    )
                  }
                  className="bg-emerald-700 hover:bg-emerald-800 text-white font-semibold"
                >
                  {isAnalyzingOcr ? 'Analyzing...' : 'Upload Screenshot(s)'}
                </Button>
              </div>
            </div>

            {/* OCR Live Progress */}
            {isAnalyzingOcr && ocrProgress && (
              <div className="mt-3 p-3 rounded-lg bg-white border border-emerald-200 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-900">
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                    Reading screenshot {ocrProgress.fileIndex + 1} of {ocrProgress.totalFiles}:{' '}
                    <span className="font-mono text-slate-600 truncate max-w-[200px]">
                      {ocrProgress.fileName}
                    </span>
                  </span>
                  <span>{ocrProgress.progress}%</span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-200"
                    style={{ width: `${ocrProgress.progress}%` }}
                  />
                </div>
                <p className="text-[10px] text-slate-500 capitalize">{ocrProgress.status}</p>
              </div>
            )}

            {/* Uploaded Thumbnails */}
            {uploadedScreenshots.length > 0 && (
              <div className="mt-3 pt-3 border-t border-emerald-200/70 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {uploadedScreenshots.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2 py-1 shadow-2xs"
                    >
                      <img
                        src={item.previewUrl}
                        alt={item.fileName}
                        className="w-6 h-6 object-cover rounded border border-slate-200"
                      />
                      <span className="text-[11px] text-slate-700 font-medium truncate max-w-[140px]">
                        {item.fileName}
                      </span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleClearScreenshots}
                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear All
                </button>
              </div>
            )}

            {/* OCR Result Banner */}
            {ocrNotice && (
              <div className="mt-3 p-2.5 rounded-lg bg-emerald-100/80 border border-emerald-300 text-emerald-900 text-[11px] font-medium flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>{ocrNotice}</span>
              </div>
            )}

            {ocrError && (
              <div className="mt-3 p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-medium flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{ocrError}</span>
              </div>
            )}
          </div>

          {/* Alternative Text Methods */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Method 2: Copy-Paste */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <span className="font-bold text-slate-800 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-nia-700 text-white flex items-center justify-center text-[11px]">
                  2
                </span>
                Method 2: Direct Copy & Paste (100% Exact)
              </span>
              <p className="text-slate-600 leading-relaxed text-[11px]">
                On your open{' '}
                <a
                  href="https://attendance.region11.nia.gov.ph/Biometrics"
                  target="_blank"
                  rel="noreferrer"
                  className="text-nia-700 underline font-semibold"
                >
                  NIA Attendance tab
                </a>
                , highlight the table rows with your mouse, press <kbd className="bg-slate-200 px-1.5 py-0.5 rounded font-mono">Ctrl+C</kbd>, then paste below.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="text-[11px] font-semibold text-nia-700 hover:text-nia-900 underline flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3 text-nia-600" />
                  Load sample data (Nov 13-17)
                </button>
              </div>
            </div>

            {/* Method 3: 1-Click Bookmarklet */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <span className="font-bold text-slate-800 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-slate-700 text-white flex items-center justify-center text-[11px]">
                  3
                </span>
                Method 3: 1-Click Browser Bookmarklet
              </span>
              <p className="text-slate-600 leading-relaxed text-[11px]">
                Copy this 1-line script and save it as a bookmark. When viewing your attendance portal, click it to copy all rows instantly!
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={handleCopyBookmarklet}
                leftIcon={copiedBookmarklet ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                className="w-full text-xs font-semibold bg-white border-slate-300 text-slate-800 hover:bg-slate-100"
              >
                {copiedBookmarklet ? 'Copied Bookmarklet Code!' : 'Copy Bookmarklet Code'}
              </Button>
            </div>
          </div>

          {/* Paste / Extracted OCR Input Area */}
          <div>
            <label className="block font-bold text-slate-700 mb-1.5 flex items-center justify-between flex-wrap gap-2">
              <span>Extracted / Pasted Attendance Lines (Editable):</span>
              {parsedSummaries.length > 0 && (
                <span className="text-emerald-700 font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Successfully parsed {parsedSummaries.length} calendar day{parsedSummaries.length > 1 ? 's' : ''}
                </span>
              )}
            </label>
            <textarea
              rows={4}
              value={rawInput}
              onChange={(e) => handleParse(e.target.value)}
              placeholder={`Upload a screenshot above OR paste attendance lines here, e.g.:\nSuccess  11/17/2026 06:20:30 PM  0  SAM LESTER R. TAGUIBAO  176959  Bio1\nSuccess  11/17/2026 08:28:17 AM  0  SAM LESTER R. TAGUIBAO  176959  Bio1...`}
              className="w-full font-mono text-xs rounded-xl border border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 p-3 bg-slate-50/50"
            />
          </div>

          {/* Parsed Preview Table */}
          {parsedSummaries.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 uppercase tracking-wide text-[11px] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                  Parsed Biometric Daily Records ({parsedSummaries.length} days)
                </span>
                <span className="text-slate-500 text-[11px]">
                  Guard House & Web punches consolidated
                </span>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 border-b border-slate-200 font-bold text-slate-700 text-[11px]">
                    <tr>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Time In</th>
                      <th className="py-2.5 px-3">Time Out</th>
                      <th className="py-2.5 px-3 text-center">Net Work Hours</th>
                      <th className="py-2.5 px-3">Biometric Device</th>
                      <th className="py-2.5 px-3 text-center">Punches</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {parsedSummaries.map((day) => (
                      <tr key={day.date} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3 font-mono font-bold text-slate-900">
                          {day.date}
                        </td>
                        <td className="py-2 px-3 font-semibold text-emerald-800">
                          {day.timeIn || '—'}
                        </td>
                        <td className="py-2 px-3 font-semibold text-blue-800">
                          {day.timeOut || '—'}
                        </td>
                        <td className="py-2 px-3 text-center font-bold font-mono text-slate-900">
                          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                            {day.totalHours.toFixed(1)} hrs
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              day.isGuardHouseVerified
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            <ShieldCheck className="w-3 h-3 text-emerald-600" />
                            {day.primaryMachine}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-center text-slate-500 font-mono text-[11px]">
                          {day.punchesCount} logs
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Options */}
              <div className="p-3 bg-emerald-50/60 rounded-xl border border-emerald-200 flex items-center justify-between text-xs text-emerald-950">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoUpdateActivities}
                    onChange={(e) => setAutoUpdateActivities(e.target.checked)}
                    className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>
                    Auto-update daily activities on these dates with official biometric hours ({parsedSummaries.map((s) => s.totalHours).join(', ')} hrs)
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* Sync Success Banner */}
          {syncApplied && (
            <div className="p-3.5 rounded-xl bg-emerald-100/80 border border-emerald-300 text-emerald-900 flex items-center justify-between animate-in fade-in">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                <span>
                  Successfully synced {parsedSummaries.length} days of official NIA Biometrics into your IPCR Tracker!
                </span>
              </div>
              <span className="text-xs text-emerald-800 font-semibold">
                Calendar & Activities Updated
              </span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <Button variant="secondary" size="md" onClick={onClose}>
            Close
          </Button>

          <Button
            variant="primary"
            size="md"
            onClick={handleApplySync}
            disabled={parsedSummaries.length === 0 || isAnalyzingOcr}
            leftIcon={<CheckCircle2 className="w-4 h-4" />}
            className="bg-emerald-700 hover:bg-emerald-800 text-white font-semibold"
          >
            {syncApplied
              ? 'Re-Sync Biometric Logs'
              : `Sync ${parsedSummaries.length} Biometric Days to Tracker`}
          </Button>
        </div>
      </div>
    </div>
  );
};
