"use client";

import Link from "next/link";
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  buildDrawResultsCsv,
  DEFAULTS,
  normalizeDrawState,
  normalizeSettings,
  STORAGE_KEYS,
  type DrawResults,
  type DrawState,
  type MediaAsset,
  type Participant,
  type Prize,
  type Settings,
} from "../lib/types";
import { APP_VERSION } from "../version";

export default function AdminPage() {
  const [form, setForm] = useState<Settings>(DEFAULTS);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [completedPrizeIds, setCompletedPrizeIds] = useState<string[]>([]);
  const [drawResults, setDrawResults] = useState<DrawResults>({});
  const [disqualified, setDisqualified] = useState<number[]>([]);
  const [round, setRound] = useState(1);
  const [refreshingResults, setRefreshingResults] = useState(false);
  const [resetPending, setResetPending] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState("");
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [importingParticipants, setImportingParticipants] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const [showParticipantsList, setShowParticipantsList] = useState(false);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordError, setPasswordError] = useState("");

  const syncDrawStateFromServer = useCallback(
    async (participantCount: number, prizes: Prize[]) => {
      setRefreshingResults(true);
      try {
        const response = await fetch("/api/draw-state", { cache: "no-store" });
        if (!response.ok) return;
        const payload = (await response.json()) as { state: DrawState; initialized: boolean };
        const prizeIds = new Set(prizes.map((p) => p.id));
        if (payload.initialized) {
          const state = normalizeDrawState(payload.state, participantCount, prizeIds);
          setRound(state.round);
          setCompletedPrizeIds(state.completedPrizeIds);
          setDrawResults(state.drawResults);
          setDisqualified(state.disqualified);
          localStorage.setItem(STORAGE_KEYS.drawn, JSON.stringify(state.drawn));
          localStorage.setItem(STORAGE_KEYS.disqualified, JSON.stringify(state.disqualified));
          localStorage.setItem(STORAGE_KEYS.completedPrizes, JSON.stringify(state.completedPrizeIds));
          localStorage.setItem(STORAGE_KEYS.drawResults, JSON.stringify(state.drawResults));
          localStorage.setItem(STORAGE_KEYS.round, String(state.round));
        }
      } finally {
        setRefreshingResults(false);
      }
    },
    [],
  );

  useEffect(() => {
    const hydrate = window.setTimeout(async () => {
      try {
        const session = await fetch("/api/auth/session", { cache: "no-store" });
        if (!session.ok) {
          setAuthChecked(true);
          return;
        }
        const sessionData = (await session.json()) as { username: string };
        setCurrentUser(sessionData.username);

        const value = localStorage.getItem(STORAGE_KEYS.settings);
        const [settingsResponse, assetsResponse, drawStateResponse, participantsResponse] =
          await Promise.all([
            fetch("/api/settings", { cache: "no-store" }),
            fetch("/api/assets", { cache: "no-store" }),
            fetch("/api/draw-state", { cache: "no-store" }),
            fetch("/api/participants", { cache: "no-store" }),
          ]);

        if (assetsResponse.ok) {
          setAssets(((await assetsResponse.json()) as { assets: MediaAsset[] }).assets);
        }
        if (participantsResponse.ok) {
          setParticipants(
            ((await participantsResponse.json()) as { participants: Participant[] }).participants,
          );
        }

        const database = (await settingsResponse.json()) as {
          settings: Settings;
          initialized: boolean;
        };
        const nextForm = database.initialized
          ? normalizeSettings(database.settings as unknown as Record<string, unknown>)
          : value
            ? normalizeSettings(JSON.parse(value) as Record<string, unknown>)
            : DEFAULTS;

        if (!database.initialized) {
          await fetch("/api/settings", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(nextForm),
          });
        }

        const prizeIds = new Set(nextForm.prizes.map((p) => p.id));
        const drawStateJson = drawStateResponse.ok
          ? ((await drawStateResponse.json()) as { state: DrawState; initialized: boolean })
          : null;

        if (drawStateJson?.initialized) {
          const state = normalizeDrawState(drawStateJson.state, nextForm.participantCount, prizeIds);
          setRound(state.round);
          setCompletedPrizeIds(state.completedPrizeIds);
          setDrawResults(state.drawResults);
          setDisqualified(state.disqualified);
        } else {
          const completed = localStorage.getItem(STORAGE_KEYS.completedPrizes);
          const savedDrawn = localStorage.getItem(STORAGE_KEYS.drawn);
          const savedResults = localStorage.getItem(STORAGE_KEYS.drawResults);
          const savedDisqualified = localStorage.getItem(STORAGE_KEYS.disqualified);
          const savedRound = localStorage.getItem(STORAGE_KEYS.round);
          const completedIds: string[] = completed ? JSON.parse(completed) : [];
          let results: DrawResults = savedResults ? JSON.parse(savedResults) : {};
          if (!savedResults && savedDrawn && completedIds.length) {
            const numbers: number[] = JSON.parse(savedDrawn);
            let offset = 0;
            results = completedIds.reduce<DrawResults>((all, id) => {
              const prize = nextForm.prizes.find((item) => item.id === id);
              if (prize) {
                all[id] = numbers.slice(offset, offset + prize.count);
                offset += prize.count;
              }
              return all;
            }, {});
          }
          const state = normalizeDrawState(
            {
              round: Number(savedRound) || 1,
              drawn: savedDrawn ? JSON.parse(savedDrawn) : [],
              disqualified: savedDisqualified ? JSON.parse(savedDisqualified) : [],
              completedPrizeIds: completedIds,
              drawResults: results,
            },
            nextForm.participantCount,
            prizeIds,
          );
          setRound(state.round);
          setCompletedPrizeIds(state.completedPrizeIds);
          setDrawResults(state.drawResults);
          setDisqualified(state.disqualified);
        }

        setForm(nextForm);
        setAuthChecked(true);
      } catch {
        setError("後台資料讀取失敗，請重新整理後再試");
        setAuthChecked(true);
      }
    }, 0);
    return () => window.clearTimeout(hydrate);
  }, []);

  const logoAssets = useMemo(() => assets.filter((asset) => asset.kind === "logo"), [assets]);
  const backgroundAssets = useMemo(
    () => assets.filter((asset) => asset.kind === "background"),
    [assets],
  );
  const completedPrizeSet = useMemo(() => new Set(completedPrizeIds), [completedPrizeIds]);
  const activePrizes = useMemo(
    () => form.prizes.filter((prize) => !completedPrizeSet.has(prize.id)),
    [completedPrizeSet, form.prizes],
  );
  const completedPrizes = useMemo(
    () => form.prizes.filter((prize) => completedPrizeSet.has(prize.id)),
    [completedPrizeSet, form.prizes],
  );
  const participantMap = useMemo(
    () => new Map(participants.map((item) => [item.number, item])),
    [participants],
  );
  const lastParticipantNumber = useMemo(
    () => participants.reduce((max, item) => Math.max(max, item.number), 0),
    [participants],
  );

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: loginUsername, password: loginPassword }),
      });
      const result = (await response
        .json()
        .catch(() => ({ error: "登入服務暫時無法使用，請稍後再試" }))) as {
        username?: string;
        error?: string;
      };
      if (!response.ok) {
        setError(result.error || "登入失敗");
        return;
      }
      window.location.reload();
    } catch {
      setError("無法連線至登入服務，請檢查網路後再試");
    } finally {
      setLoginBusy(false);
    }
  }

  async function logout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      window.location.reload();
    } catch {
      setError("登出失敗，請檢查網路後再試");
    }
  }

  async function uploadAsset(file: File, kind: "logo" | "background") {
    const data = new FormData();
    data.set("file", file);
    data.set("kind", kind);
    const response = await fetch("/api/assets", { method: "POST", body: data });
    const result = (await response.json()) as { asset?: MediaAsset; error?: string };
    if (!response.ok || !result.asset) {
      setError(result.error || "圖片儲存失敗");
      return;
    }
    setAssets((current) => [result.asset!, ...current]);
    setForm((current) => ({ ...current, [kind]: result.asset!.url }));
    setError("");
    setSaved(false);
  }

  async function chooseLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
      setError("Logo 僅支援 PNG、JPG、WebP 或 GIF");
      event.target.value = "";
      return;
    }
    if (file.size > 1024 * 1024) {
      const message = "Logo 檔案超過 1MB，請選擇較小的圖片";
      window.alert(message);
      setError(message);
      event.target.value = "";
      return;
    }
    await uploadAsset(file, "logo");
    event.target.value = "";
  }

  async function chooseBackground(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("背景僅支援 PNG、JPG 或 WebP");
      event.target.value = "";
      return;
    }
    if (file.size > 1024 * 1024) {
      const message = "背景圖片超過 1MB，請選擇較小的圖片";
      window.alert(message);
      setError(message);
      event.target.value = "";
      return;
    }
    await uploadAsset(file, "background");
    event.target.value = "";
  }

  async function importParticipantsExcel(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      setError("僅支援 .xlsx、.xls 或 .csv 檔案");
      event.target.value = "";
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("名單檔案不可超過 2MB");
      event.target.value = "";
      return;
    }

    setImportingParticipants(true);
    setError("");
    setImportMessage("");
    try {
      const data = new FormData();
      data.set("file", file);
      const response = await fetch("/api/participants/import", { method: "POST", body: data });
      const result = (await response.json().catch(() => ({}))) as {
        participants?: Participant[];
        count?: number;
        participantCount?: number;
        error?: string;
      };
      if (!response.ok || !result.participants) {
        setError(result.error || "人員名單匯入失敗");
        return;
      }
      setParticipants(result.participants);
      if (result.participantCount) {
        setForm((current) => {
          const next = { ...current, participantCount: result.participantCount! };
          localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(next));
          return next;
        });
      }
      setImportMessage(`✓ 已成功匯入 ${result.count ?? result.participants.length} 位參加抽獎人員`);
      setShowParticipantsList(true);
    } catch {
      setError("無法連線至伺服器匯入名單，請稍後再試");
    } finally {
      setImportingParticipants(false);
      event.target.value = "";
    }
  }

  async function clearParticipantsList() {
    if (!window.confirm("確定清除已匯入的人員名單？")) return;
    try {
      const response = await fetch("/api/participants", { method: "DELETE" });
      if (!response.ok) {
        setError("清除人員名單失敗");
        return;
      }
      setParticipants([]);
      setImportMessage("");
      setShowParticipantsList(false);
      setError("");
    } catch {
      setError("無法連線至伺服器清除名單");
    }
  }

  async function deleteAsset(asset: MediaAsset) {
    if (!window.confirm(`確定刪除「${asset.name}」？`)) return;
    const response = await fetch("/api/assets", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: asset.id }),
    });
    if (!response.ok) {
      setError("素材刪除失敗");
      return;
    }
    setAssets((current) => current.filter((item) => item.id !== asset.id));
    setForm((current) => ({
      ...current,
      [asset.kind]: current[asset.kind] === asset.url ? "" : current[asset.kind],
    }));
    setSaved(false);
  }

  function updatePrize(id: string, patch: Partial<Prize>) {
    setForm((current) => ({
      ...current,
      prizes: current.prizes.map((prize) => (prize.id === id ? { ...prize, ...patch } : prize)),
    }));
    setSaved(false);
    setError("");
  }

  function addPrize() {
    setForm((current) => ({
      ...current,
      prizes: [...current.prizes, { id: `prize-${Date.now()}`, name: "", count: 1, provider: "" }],
    }));
    setSaved(false);
    setError("");
  }

  function removePrize(id: string) {
    setForm((current) => ({
      ...current,
      prizes: current.prizes.filter((prize) => prize.id !== id),
    }));
    setSaved(false);
    setError("");
  }

  async function save() {
    const lines = form.theme
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (!lines.length) {
      setError("請填寫活動主題");
      return;
    }
    if (lines.length > 2) {
      setError("活動主題最多輸入兩行");
      return;
    }
    if (!form.prizes.length) {
      setError("請至少新增一個獎項");
      return;
    }
    const emptyActiveIndex = activePrizes.findIndex((prize) => !prize.name.trim());
    if (emptyActiveIndex !== -1) {
      setError(
        `第 ${String(emptyActiveIndex + 1).padStart(2, "0")} 個獎項尚未填寫「獎項名稱」，請補填或刪除該列`,
      );
      return;
    }
    if (form.prizes.some((prize) => !prize.name.trim())) {
      setError("有獎項的「獎項名稱」為空白，請檢查所有獎項");
      return;
    }
    const effectiveCount =
      lastParticipantNumber > 0
        ? lastParticipantNumber
        : Math.min(999, Math.max(1, Number(form.participantCount) || 1));
    const normalized: Settings = {
      ...form,
      theme: lines.join("\n"),
      participantCount: effectiveCount,
      prizes: form.prizes.map((prize) => ({
        ...prize,
        name: prize.name.trim(),
        provider: prize.provider.trim(),
        count: Math.min(20, Math.max(1, Number(prize.count) || 1)),
      })),
    };
    if (
      normalized.prizes.some((prize) => prize.count > normalized.participantCount) &&
      participants.length === 0
    ) {
      setError("單一獎項數量不可超過參加抽獎人數");
      return;
    }
    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(normalized),
      });
      const result = (await response.json().catch(() => ({}))) as {
        settings?: Settings;
        error?: string;
      };
      if (!response.ok || !result.settings) {
        setError(result.error || "資料庫儲存失敗");
        return;
      }
      localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(result.settings));
      setForm(result.settings);
      setError("");
      setSaved(true);
    } catch {
      setError("無法連線至資料庫，請檢查網路後再試");
    }
  }

  function exportCsv() {
    const validCompleted = completedPrizeIds
      .map((id) => form.prizes.find((prize) => prize.id === id))
      .filter((prize): prize is Prize => Boolean(prize));
    if (!validCompleted.length) {
      setError("目前沒有可匯出的已抽項目");
      return;
    }
    const hasNumbers = validCompleted.some((prize) => (drawResults[prize.id] || []).length > 0);
    if (!hasNumbers) {
      setError("已抽項目尚無可匯出的中獎號碼");
      return;
    }

    const csv = buildDrawResultsCsv(
      form.theme,
      form.prizes,
      completedPrizeIds,
      drawResults,
      participants,
    );
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `尾牙抽獎紀錄_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setError("");
  }

  async function resetDraw() {
    if (!resetPending) {
      setResetPending(true);
      setResetDone(false);
      setError("請再按一次「確認重設」，即可清除雲端與本機所有抽獎紀錄");
      return;
    }
    try {
      const response = await fetch("/api/draw-state", { method: "DELETE" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setError(body.error || "雲端重設失敗，請稍後再試");
        setResetPending(false);
        return;
      }
      localStorage.removeItem(STORAGE_KEYS.drawn);
      localStorage.removeItem(STORAGE_KEYS.completedPrizes);
      localStorage.removeItem(STORAGE_KEYS.drawResults);
      localStorage.removeItem(STORAGE_KEYS.round);
      localStorage.removeItem(STORAGE_KEYS.disqualified);
      setCompletedPrizeIds([]);
      setDrawResults({});
      setDisqualified([]);
      setRound(1);
      setResetPending(false);
      setResetDone(true);
      setError("");
    } catch {
      setError("無法連線至伺服器重設抽獎紀錄");
      setResetPending(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError("");
    setPasswordMessage("");
    if (newPassword.length < 8) {
      setPasswordError("新密碼長度至少需 8 個字元");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("兩次輸入的新密碼不一致");
      return;
    }
    setPasswordBusy(true);
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const result = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok) {
        setPasswordError(result.error || "密碼變更失敗");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordMessage("✓ 密碼已更新，其他裝置已自動登出");
    } catch {
      setPasswordError("無法連線至伺服器，請稍後再試");
    } finally {
      setPasswordBusy(false);
    }
  }

  if (!authChecked) {
    return (
      <main className="admin-page">
        <section className="login-card">
          <p>後台資料載入中…</p>
        </section>
      </main>
    );
  }

  if (!currentUser) {
    return (
      <main className="admin-page">
        <section className="login-card">
          <p className="login-kicker">EVENT CONTROL</p>
          <h1>後台登入</h1>
          <p>請輸入管理員帳號與密碼。</p>
          <form onSubmit={login}>
            <label className="admin-field">
              <span>帳號</span>
              <input
                autoComplete="username"
                value={loginUsername}
                onChange={(event) => setLoginUsername(event.target.value)}
              />
            </label>
            <label className="admin-field">
              <span>密碼</span>
              <input
                type="password"
                autoComplete="current-password"
                value={loginPassword}
                onChange={(event) => setLoginPassword(event.target.value)}
              />
            </label>
            {error && (
              <p className="admin-error" role="alert">
                {error}
              </p>
            )}
            <button className="save-button" type="submit" disabled={loginBusy}>
              {loginBusy ? "登入中…" : "登入後台"}
            </button>
          </form>
          <Link className="back-front-link" href="/">
            返回抽獎前台 →
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="admin-page admin-dashboard">
      <div className="admin-shell">
        <header className="admin-topbar">
          <div>
            <p className="admin-kicker">EVENT CONTROL CENTER</p>
            <h1>抽獎後台設定</h1>
            <div className="admin-meta-pills">
              <span>管理員：{currentUser}</span>
              <span>系統版本 v{APP_VERSION}</span>
            </div>
          </div>
          <div className="admin-heading-actions">
            <Link className="header-action-button is-primary" href="/">
              前往抽獎舞台 →
            </Link>
            <button type="button" className="header-action-button" onClick={() => void logout()}>
              登出
            </button>
          </div>
        </header>

        <section className="admin-kpi-grid" aria-label="活動即時概況">
          <article className={`kpi-card ${lastParticipantNumber === 0 ? "is-warning" : ""}`}>
            <span className="kpi-label">參加抽獎人數</span>
            <strong className="kpi-value">
              {lastParticipantNumber > 0 ? `${lastParticipantNumber} 人` : "尚未匯入"}
            </strong>
            <small>
              {participants.length > 0
                ? `共匯入 ${participants.length} 筆人員資料`
                : "請至下方匯入 Excel 名單"}
            </small>
          </article>
          <article className="kpi-card">
            <span className="kpi-label">獎項開獎進度</span>
            <strong className="kpi-value">
              {completedPrizes.length} / {form.prizes.length}
            </strong>
            <small>尚餘 {activePrizes.length} 個待抽獎項</small>
          </article>
          <article className="kpi-card">
            <span className="kpi-label">目前抽獎輪次</span>
            <strong className="kpi-value">第 {round} 輪</strong>
            <small>雲端 D1 即時同步中</small>
          </article>
          <article className="kpi-card">
            <span className="kpi-label">未出席排除人數</span>
            <strong className="kpi-value">{disqualified.length} 人</strong>
            <small>跨輪維持排除資格</small>
          </article>
        </section>

        {/* Section 01: Theme & Visual Assets */}
        <section className="admin-panel-card">
          <div className="panel-card-header">
            <span className="panel-badge">01</span>
            <div>
              <h2>活動主題與舞台視覺</h2>
              <p>設定迎賓主畫面與抽獎舞台的活動標題、單位 Logo 與背景圖片。</p>
            </div>
          </div>

          <label className="admin-field">
            <span>活動主題（最多兩行）</span>
            <textarea
              rows={2}
              maxLength={60}
              value={form.theme}
              onChange={(e) => {
                if (e.target.value.split("\n").length <= 2) {
                  setForm({ ...form, theme: e.target.value });
                }
                setSaved(false);
              }}
              placeholder={"第一行活動主題\n第二行活動主題"}
            />
            <small>按 Enter 可換到第二行，前台迎賓畫面會依照相同斷行方式呈現。</small>
          </label>

          <div className="media-two-col">
            <div className="media-subcard">
              <h3>活動 Logo</h3>
              <div className="media-editor-body">
                <div className="logo-preview">
                  {form.logo ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={form.logo} alt="Logo 預覽" />
                  ) : (
                    <div>
                      <strong>福</strong>
                      <span>預設 Logo</span>
                    </div>
                  )}
                </div>
                <div className="media-editor-controls">
                  <label className="upload-button">
                    選擇 Logo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={chooseLogo}
                    />
                  </label>
                  <p>支援 PNG、JPG、WebP、GIF（小於 1MB），建議使用透明背景 PNG。</p>
                  {form.logo && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        setForm({ ...form, logo: "" });
                        setSaved(false);
                      }}
                    >
                      恢復預設 Logo
                    </button>
                  )}
                </div>
              </div>
              {logoAssets.length > 0 && (
                <div className="asset-library" aria-label="已上傳 Logo">
                  {logoAssets.map((asset) => (
                    <div
                      className={form.logo === asset.url ? "asset-card is-selected" : "asset-card"}
                      key={asset.id}
                    >
                      <button
                        type="button"
                        className="asset-select"
                        onClick={() => {
                          setForm((current) => ({ ...current, logo: asset.url }));
                          setSaved(false);
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={asset.url} alt={asset.name} />
                      </button>
                      <small title={asset.name}>{asset.name}</small>
                      <button
                        type="button"
                        className="asset-delete"
                        onClick={() => void deleteAsset(asset)}
                      >
                        刪除
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="media-subcard">
              <h3>舞台背景圖片</h3>
              <div className="media-editor-body">
                <div
                  className="background-preview"
                  style={
                    form.background ? { backgroundImage: `url(${form.background})` } : undefined
                  }
                >
                  <span>{form.background ? "背景預覽" : "預設紅金背景"}</span>
                </div>
                <div className="media-editor-controls">
                  <label className="upload-button">
                    選擇背景
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={chooseBackground}
                    />
                  </label>
                  <p>自動等比填滿前台滿版畫面，支援 PNG、JPG、WebP（小於 1MB）。</p>
                  {form.background && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        setForm({ ...form, background: "" });
                        setSaved(false);
                      }}
                    >
                      恢復預設背景
                    </button>
                  )}
                </div>
              </div>
              {backgroundAssets.length > 0 && (
                <div className="asset-library" aria-label="已上傳背景">
                  {backgroundAssets.map((asset) => (
                    <div
                      className={
                        form.background === asset.url ? "asset-card is-selected" : "asset-card"
                      }
                      key={asset.id}
                    >
                      <button
                        type="button"
                        className="asset-select"
                        onClick={() => {
                          setForm((current) => ({ ...current, background: asset.url }));
                          setSaved(false);
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={asset.url} alt={asset.name} />
                      </button>
                      <small title={asset.name}>{asset.name}</small>
                      <button
                        type="button"
                        className="asset-delete"
                        onClick={() => void deleteAsset(asset)}
                      >
                        刪除
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Section 02: Participants Excel Management */}
        <section className="admin-panel-card">
          <div className="panel-card-header">
            <span className="panel-badge">02</span>
            <div>
              <h2>參加抽獎人員名單</h2>
              <p>下載空白 Excel 填寫序號、科室、姓名後匯入；人數自動以名單最後一號為主。</p>
            </div>
          </div>

          <div className="participant-status-bar">
            {lastParticipantNumber > 0 ? (
              <div className="participant-count-display">
                <strong>{lastParticipantNumber}</strong>
                <span>人</span>
                <small>共匯入 {participants.length} 筆人員資料</small>
              </div>
            ) : (
              <div className="participant-count-display is-empty" role="status">
                <strong>抽獎名單尚未匯入</strong>
              </div>
            )}

            <div className="participant-import-actions">
              <a
                className="template-download-button"
                href="/api/participants/template"
                download="參加抽獎人員空白名單.xlsx"
              >
                ⬇ 下載空白名單
              </a>
              <label className="upload-button">
                {importingParticipants ? "匯入中…" : "⬆ 匯入人員名單"}
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                  disabled={importingParticipants}
                  onChange={(event) => void importParticipantsExcel(event)}
                />
              </label>
              {participants.length > 0 && (
                <button
                  type="button"
                  className="refresh-button"
                  onClick={() => setShowParticipantsList((open) => !open)}
                >
                  {showParticipantsList ? "收合名單" : `檢視名單（${participants.length}）`}
                </button>
              )}
              {participants.length > 0 && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => void clearParticipantsList()}
                >
                  清除名單
                </button>
              )}
            </div>
          </div>

          {importMessage && <p className="saved-message import-feedback">{importMessage}</p>}

          {showParticipantsList && participants.length > 0 && (
            <div className="participant-table-wrap">
              <table className="participant-table">
                <thead>
                  <tr>
                    <th>序號</th>
                    <th>科室</th>
                    <th>姓名</th>
                  </tr>
                </thead>
                <tbody>
                  {participants.map((person) => (
                    <tr key={person.number}>
                      <td>{String(person.number).padStart(3, "0")}</td>
                      <td>{person.department || "—"}</td>
                      <td>{person.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Section 03: Prizes & Completed Results */}
        <section className="admin-panel-card">
          <div className="panel-card-header panel-card-header-split">
            <div className="panel-header-left">
              <span className="panel-badge">03</span>
              <div>
                <h2>獎項設定與得獎紀錄</h2>
                <p>設定待抽獎項與名額，並即時檢視與匯出已開獎名單。</p>
              </div>
            </div>
            <button type="button" className="add-prize-button" onClick={addPrize}>
              ＋ 新增獎項
            </button>
          </div>

          <div className="prize-editor-list">
            {activePrizes.length === 0 ? (
              <p className="empty-completed-hint">目前沒有待抽獎項，可點擊右上方「＋ 新增獎項」加入。</p>
            ) : (
              activePrizes.map((prize, index) => (
                <div className="prize-editor-row" key={prize.id}>
                  <span className="prize-index">{String(index + 1).padStart(2, "0")}</span>
                  <label className="admin-field">
                    <span>獎項名稱</span>
                    <input
                      maxLength={40}
                      value={prize.name}
                      onChange={(e) => updatePrize(prize.id, { name: e.target.value })}
                      placeholder="請輸入獎項名稱"
                    />
                  </label>
                  <label className="admin-field prize-provider">
                    <span>獎項提供單位／人</span>
                    <input
                      maxLength={60}
                      value={prize.provider}
                      onChange={(e) => updatePrize(prize.id, { provider: e.target.value })}
                      placeholder="請輸入提供單位或姓名"
                    />
                  </label>
                  <label className="admin-field prize-quantity">
                    <span>獎品數量</span>
                    <div className="admin-number">
                      <input
                        type="number"
                        min="1"
                        max="20"
                        value={prize.count}
                        onChange={(e) =>
                          updatePrize(prize.id, {
                            count: Math.min(20, Math.max(1, Number(e.target.value) || 1)),
                          })
                        }
                      />
                      <span>名</span>
                    </div>
                  </label>
                  <button
                    type="button"
                    className="remove-prize-button"
                    onClick={() => removePrize(prize.id)}
                    disabled={form.prizes.length === 1}
                  >
                    刪除
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="completed-prizes">
            <div className="completed-heading">
              <div>
                <h3>已抽項目（雲端即時同步）</h3>
                <p>
                  中獎號碼即時同步至資料庫，支援跨裝置檢核與匯出。
                  {disqualified.length > 0 &&
                    `｜已排除未出席號碼：${disqualified.map((n) => String(n).padStart(3, "0")).join("、")}`}
                </p>
              </div>
              <div className="completed-heading-actions">
                <button
                  type="button"
                  className="refresh-button"
                  disabled={refreshingResults}
                  onClick={() => void syncDrawStateFromServer(form.participantCount, form.prizes)}
                >
                  {refreshingResults ? "同步中…" : "重新整理名單"}
                </button>
                {completedPrizes.length > 0 && (
                  <button type="button" className="export-button" onClick={exportCsv}>
                    匯出 CSV（Excel 相容）
                  </button>
                )}
              </div>
            </div>
            {completedPrizes.length === 0 ? (
              <p className="empty-completed-hint">目前尚未抽出任何獎項。</p>
            ) : (
              completedPrizes.map((prize) => (
                <div className="completed-prize" key={prize.id}>
                  <div>
                    <strong>{prize.name}</strong>
                    <small>{prize.provider || "未填寫提供單位／人"}</small>
                  </div>
                  <span>{prize.count} 名</span>
                  <div className="completed-numbers" aria-label={`${prize.name}中獎號碼`}>
                    {(drawResults[prize.id] || []).map((number, idx) => {
                      const person = participantMap.get(number);
                      return (
                        <b
                          key={`${number}-${idx}`}
                          title={
                            person
                              ? `${person.department ? `${person.department} ` : ""}${person.name}`
                              : undefined
                          }
                        >
                          {String(number).padStart(3, "0")}
                          {person ? <small className="winner-chip-name">{person.name}</small> : null}
                        </b>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Section 04: Maintenance & Security (2-column) */}
        <section className="admin-two-col-footer">
          <article className="admin-panel-card is-danger-card">
            <div className="panel-card-header">
              <span className="panel-badge is-danger">04</span>
              <div>
                <h2>重設抽獎紀錄</h2>
                <p>清除雲端與本機所有中獎號碼與未出席名單，恢復第 1 輪。活動設定與人員名單保留。</p>
              </div>
            </div>
            <div className="reset-actions">
              <button
                type="button"
                className={
                  resetPending ? "admin-reset-button is-confirming" : "admin-reset-button"
                }
                onClick={() => void resetDraw()}
              >
                {resetPending ? "確認重設所有紀錄" : "重設抽獎"}
              </button>
              {resetPending && (
                <button
                  type="button"
                  className="cancel-reset-button"
                  onClick={() => {
                    setResetPending(false);
                    setError("");
                  }}
                >
                  取消
                </button>
              )}
              {resetDone && <span className="saved-message">✓ 雲端與本機抽獎紀錄已重設</span>}
            </div>
          </article>

          <article className="admin-panel-card">
            <div className="panel-card-header">
              <span className="panel-badge">05</span>
              <div>
                <h2>帳號安全（變更密碼）</h2>
                <p>更新管理員密碼後，其他裝置的登入工作階段將自動登出。</p>
              </div>
            </div>
            <form className="password-form-stacked" onSubmit={(e) => void changePassword(e)}>
              <label className="admin-field">
                <span>目前密碼</span>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </label>
              <div className="password-pair">
                <label className="admin-field">
                  <span>新密碼（至少 8 碼）</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </label>
                <label className="admin-field">
                  <span>確認新密碼</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </label>
              </div>
              <div className="password-form-actions">
                <button type="submit" className="add-prize-button" disabled={passwordBusy}>
                  {passwordBusy ? "更新中…" : "更新管理員密碼"}
                </button>
                {passwordMessage && <span className="saved-message">{passwordMessage}</span>}
                {passwordError && (
                  <span className="admin-error" role="alert">
                    {passwordError}
                  </span>
                )}
              </div>
            </form>
          </article>
        </section>
      </div>

      {/* Sticky Save Bar */}
      <div className="admin-sticky-bar">
        <div className="admin-sticky-inner">
          <div className="admin-sticky-status">
            {error ? (
              <span className="admin-error" role="alert">
                {error}
              </span>
            ) : saved ? (
              <span className="saved-message">✓ 設定已儲存並套用至抽獎舞台</span>
            ) : (
              <span className="sticky-hint">修改活動主題、圖片或獎項後，請點擊右側儲存套用</span>
            )}
          </div>
          <div className="admin-sticky-actions">
            <Link className="header-action-button" href="/">
              返回抽獎舞台 →
            </Link>
            <button type="button" className="save-button" onClick={() => void save()}>
              儲存並套用設定
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
