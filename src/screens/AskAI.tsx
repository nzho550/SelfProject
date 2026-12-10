import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useApp } from "../state";
import { db, now, uid } from "../db/db";
import type { ChatMessage, ProposalRecord } from "../db/types";
import { acceptProposal, previewProposal, rejectProposal, storeProposals } from "../db/actions";
import { callAi, computeProgressFacts } from "../lib/ai";
import { formatShort } from "../lib/dates";
import { MealCard, fromOption } from "../components/MealCard";
import { IconSend, IconSpark } from "../components/Icons";

const SHORTCUTS = [
  "What can I cook tonight?",
  "How is my waist trending?",
  "Adjust tomorrow's meals",
  "Plan a smaller earlier meal",
  "How do my weekend bubble teas fit in?",
  "How many calories in my coffee?",
];

export function AskScreen() {
  const { profile, ai, online, pendingAsk, clearPendingAsk, go, refreshAi } = useApp();
  const messages = useLiveQuery(
    () => db.chats.where("[profileId+createdAt]").between([profile.profileId, 0], [profile.profileId, Infinity]).toArray(),
    [profile.profileId],
  );
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages?.length, busy]);

  useEffect(() => {
    if (pendingAsk) {
      clearPendingAsk();
      send(pendingAsk);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAsk]);

  const aiReady = ai.ai && online;

  async function addMsg(m: Omit<ChatMessage, "id" | "createdAt" | "updatedAt" | "profileId">) {
    const t = now();
    const row: ChatMessage = { ...m, id: uid(), profileId: profile.profileId, createdAt: t, updatedAt: t };
    await db.chats.add(row);
    return row;
  }

  async function localAnswer(text: string): Promise<boolean> {
    const q = text.toLowerCase();
    if (/trend|progress|waist.*(going|doing)|how.*waist/.test(q)) {
      const { facts, evidence } = await computeProgressFacts(profile);
      await addMsg({
        role: "assistant",
        content: `Here's what your entries show (calculated on this device):\n- ${facts.join("\n- ")}\n\nSingle-day changes are mostly water and food volume, so the multi-week average is the useful signal.`,
        evidence: evidence.filter((e) => e.kind === "trend" || e.id.startsWith("waist:")).slice(-10),
        source: "local",
      });
      return true;
    }
    if (/cook|eat tonight|dinner|meal/.test(q)) {
      await addMsg({ role: "assistant", content: "AI is off, but the Meals screen can match your pantry against your recipe library. Opening it for you.", source: "local" });
      setTimeout(() => go("meals"), 600);
      return true;
    }
    return false;
  }

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    setInput("");
    await addMsg({ role: "user", content });
    setBusy(true);
    try {
      if (!aiReady) {
        if (!(await localAnswer(content))) {
          await addMsg({
            role: "assistant",
            content: online
              ? "AI isn't set up on the server yet, so I can only answer progress questions from your data here. Logging, charts and meal ideas all work without it. See README → “Enable AI”."
              : "You're offline. Logging still works and syncs nowhere: it's all on this device. Ask again when you're back online.",
            source: "local",
          });
        }
        return;
      }
      const history = (messages ?? [])
        .filter((m) => !m.error)
        .slice(-10)
        .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
      const { response, context } = await callAi(profile, "chat", [...history, { role: "user", content }]);
      const evidence = response.evidenceIds.map((id) => context.evidence.find((e) => e.id === id)).filter(Boolean) as ChatMessage["evidence"];
      const msg = await addMsg({
        role: "assistant",
        content: response.reply,
        followUpQuestion: response.followUpQuestion,
        assumptions: response.assumptions,
        evidence,
        mealOptions: response.mealOptions,
        source: response.source,
      });
      if (response.proposals.length) {
        const ids = await storeProposals(profile.profileId, msg.id, response.proposals);
        await db.chats.update(msg.id, { proposalIds: ids });
      }
    } catch (e) {
      await addMsg({ role: "assistant", content: (e as Error).message, error: true, source: "local" });
      refreshAi();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!aiReady && (
        <div className="banner info small">
          {online ? (
            <>AI is off on the server. Progress questions are answered from your data on this device; everything else in the app works without AI.</>
          ) : (
            <>You're offline. Logging and charts work; AI answers need a connection.</>
          )}
        </div>
      )}
      {ai.mode === "mock" && <div className="banner warn small">Test mode: AI answers are canned responses (AI_MOCK=1).</div>}

      <div className="chat" aria-live="polite">
        {messages?.length === 0 && (
          <div className="card empty">
            <div className="art"><IconSpark /></div>
            <div className="h3" style={{ color: "var(--ink)" }}>Ask about meals, drinks or your trends</div>
            <div className="small">Answers use your saved preferences, pantry and measurements. Anything that would change your data shows up as an update for you to accept or reject.</div>
          </div>
        )}
        {messages?.map((m) => <Bubble key={m.id} m={m} />)}
        {busy && (
          <div className="bubble assistant"><div className="dots" aria-label="Thinking"><span /><span /><span /></div></div>
        )}
        <div ref={endRef} />
      </div>

      <div className="shortcuts" role="group" aria-label="Shortcuts">
        {SHORTCUTS.map((s) => (
          <button key={s} className="chip" onClick={() => send(s)} disabled={busy}>{s}</button>
        ))}
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <textarea
          rows={1}
          aria-label="Message"
          placeholder={aiReady ? "e.g. I usually pour 200 mL of 2% milk" : "Ask about your waist trend"}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
        />
        <button className="btn" type="submit" aria-label="Send" disabled={!input.trim() || busy} style={{ width: 48, padding: 0 }}>
          <IconSend />
        </button>
      </form>
      {(messages?.length ?? 0) > 0 && (
        <button
          className="link small"
          style={{ alignSelf: "center", color: "var(--muted)" }}
          onClick={async () => {
            await db.chats.where("profileId").equals(profile.profileId).delete();
          }}
        >
          Clear conversation
        </button>
      )}
    </>
  );
}

function Bubble({ m }: { m: ChatMessage }) {
  const proposals = useLiveQuery(
    async (): Promise<(ProposalRecord | undefined)[]> => (m.proposalIds?.length ? db.proposals.bulkGet(m.proposalIds) : []),
    [m.proposalIds?.join()],
  );
  if (m.role === "user") return <div className="bubble user">{m.content}</div>;
  return (
    <div className="stack" style={{ alignSelf: "stretch" }}>
      <div className={`bubble assistant ${m.error ? "error" : ""}`}>
        {m.content}
        {m.followUpQuestion && <div className="followup">{m.followUpQuestion}</div>}
        {m.assumptions && m.assumptions.length > 0 && (
          <div className="assumptions">
            Assumptions:
            <ul>{m.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        )}
        {m.evidence && m.evidence.length > 0 && (
          <div className="evidence">
            <div className="tiny muted" style={{ fontWeight: 700, marginBottom: 2 }}>BASED ON</div>
            {m.evidence.map((e) => (
              <div className="evidence-item" key={e.id}>
                <span>
                  {e.kind === "trend" ? <span className="badge neutral" style={{ marginRight: 6 }}>calc</span> : e.kind === "measurement" ? <span className="badge measured" style={{ marginRight: 6 }}>measured</span> : null}
                  {e.label}
                </span>
                {e.date && <span className="muted">{formatShort(e.date)}</span>}
              </div>
            ))}
          </div>
        )}
        {m.source === "local" && !m.error && <div className="tiny muted" style={{ marginTop: 8 }}>Answered on device, no AI used.</div>}
      </div>
      {proposals?.filter(Boolean).map((p) => <ProposalCard key={p!.id} rec={p!} />)}
      {m.mealOptions?.map((o, i) => <MealCard key={i} meal={fromOption(o)} />)}
    </div>
  );
}

function ProposalCard({ rec }: { rec: ProposalRecord }) {
  const { toast } = useApp();
  const preview = useLiveQuery(() => previewProposal(rec), [rec.id, rec.status]);
  const [busy, setBusy] = useState(false);
  const label =
    rec.status === "accepted" ? "Saved" : rec.status === "rejected" ? "Not saved" : rec.status === "failed" ? "Couldn't apply" : "Proposed update";
  return (
    <div className={`proposal ${rec.status}`} role="group" aria-label="Proposed update">
      <div className="spread">
        <span className={`badge ${rec.status === "accepted" ? "measured" : rec.status === "pending" ? "suggest" : "neutral"}`}>{label}</span>
        {rec.status === "pending" && <span className="tiny muted">Nothing changes until you accept</span>}
      </div>
      <div className="lines">
        {rec.status === "pending" && preview?.ok
          ? preview.lines.map((l) => <div key={l}>{l}</div>)
          : <div>{rec.summary}</div>}
      </div>
      {rec.status === "pending" && preview && !preview.ok && <div className="error-text small" style={{ marginBottom: 8 }}>{preview.reason}</div>}
      {rec.status === "failed" && rec.failureReason && <div className="small muted">{rec.failureReason}</div>}
      {rec.status === "pending" && (
        <div className="row">
          <button
            className="btn sm"
            style={{ flex: 1 }}
            disabled={busy || !preview?.ok}
            onClick={async () => {
              setBusy(true);
              try {
                await acceptProposal(rec);
                toast("Update saved");
              } catch (e) {
                toast((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Accept
          </button>
          <button className="btn sm ghost" style={{ flex: 1 }} disabled={busy} onClick={() => rejectProposal(rec.id)}>
            Reject
          </button>
        </div>
      )}
    </div>
  );
}
