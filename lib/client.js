/**
 * dsh-osteochondral-repair client half: one right-Sidebar tab that shows every
 * subagent of the current session — its live status, the tools it is calling,
 * the conversation it is having, and the files it produced.
 *
 * Hand-authored module in the loader's lazy-CJS bundle format: executing it
 * registers a factory, and the factory body runs at materialization. React
 * comes from the frozen platform module table, so there is no bundler step and
 * no non-baseline external request.
 *
 * Data comes from the product's own client face, never from a private channel:
 * the session list store carries each parent's durable subagent catalog (with
 * live `running`/`inactive` activity), and `remote.session.follow` streams one
 * child's durable events through the product's gateway.
 */
window.__ModuleLoader__.load({
	id: "dsh-osteochondral-repair",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const React = require("react");

		/** Tab-type identity: the registry key and the body slot key. */
		const ID = "dsh-osteochondral-repair/subagents";
		/** Page kind: what `sidebarRight.openTab` names. */
		const KIND = "bone-subagents";
		/** Locale namespace of this half. */
		const NS = "boneSubagents";

		const RUN = "#3b82f6";
		const BAD = "#ef4444";
		const DONE = "#22c55e";
		const QUIET = "rgba(127,127,127,.75)";
		const WRITE_TOOLS = /^(write|edit|create|apply_patch|multiedit|write_file)/i;
		const PATH_KEYS = ["file_path", "path", "filePath", "target"];
		/** Bounded fan-out: one follow stream per child, and no more than this many. */
		const MAX_STREAMS = 12;
		/** Bounded per-child trace retention. */
		const MAX_ROWS = 2000;
		/** Rows rendered per child before the reader asks for more. */
		const TRACE_WINDOW = 90;

		const ICONS = [["文献", "\u{1F4DA}"], ["界面", "\u{1F52C}"], ["配方", "\u{1F9EA}"], ["图像", "\u{1F4D0}"], ["体内", "\u{1F407}"], ["转录", "\u{1F9EC}"], ["代谢", "\u{2697}"], ["吸附", "\u{269B}"], ["DFT", "\u{269B}"]];
		const KIND_LABEL = { meta: "声明", task: "委派", turn: "轮次", tool: "工具", result: "结果", error: "错误", say: "输出", end: "结束" };
		const KIND_COLOR = { tool: "#3b82f6", error: "#ef4444", task: "#a855f7" };

		const S = {
			wrap: { padding: "10px 10px 24px", fontFamily: "ui-sans-serif, system-ui, sans-serif", fontSize: "13px", lineHeight: 1.5, height: "100%", overflowY: "auto", boxSizing: "border-box" },
			bar: { display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" },
			title: { fontWeight: 600 },
			dim: { opacity: 0.6, fontSize: "11px" },
			btn: { marginLeft: "auto", border: "1px solid rgba(127,127,127,.4)", background: "transparent", color: "inherit", borderRadius: "6px", padding: "2px 8px", fontSize: "11px", cursor: "pointer" },
			btnSmall: { border: "1px solid rgba(127,127,127,.4)", background: "transparent", color: "inherit", borderRadius: "6px", padding: "1px 6px", fontSize: "11px", cursor: "pointer", whiteSpace: "nowrap" },
			card: { border: "1px solid rgba(127,127,127,.28)", borderRadius: "10px", padding: "8px 10px", marginBottom: "8px", background: "rgba(127,127,127,.06)" },
			cardOpen: { borderColor: "rgba(59,130,246,.55)", background: "rgba(59,130,246,.07)" },
			row: { display: "flex", alignItems: "center", gap: "6px" },
			label: { fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
			chip: { fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: "11px", padding: "1px 6px", borderRadius: "6px", background: "rgba(127,127,127,.18)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "160px" },
			dot: { width: "8px", height: "8px", borderRadius: "50%", flex: "0 0 auto" },
			say: { marginTop: "5px", fontSize: "12px", opacity: 0.85, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" },
			arts: { marginTop: "5px", fontSize: "11px", opacity: 0.75, wordBreak: "break-all" },
			trace: { marginTop: "8px", borderTop: "1px solid rgba(127,127,127,.25)", paddingTop: "6px", maxHeight: "380px", overflowY: "auto" },
			trow: { display: "flex", gap: "6px", padding: "3px 0", fontSize: "11.5px", borderBottom: "1px solid rgba(127,127,127,.12)" },
			tkind: { flex: "0 0 46px", opacity: 0.6, textAlign: "right" },
			tbody: { flex: 1, minWidth: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" },
			chipTool: { display: "inline-block", fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: "11px", padding: "1px 6px", borderRadius: "6px", background: "rgba(59,130,246,.16)", color: "#3b82f6" },
			timeline: { border: "1px solid rgba(127,127,127,.22)", borderRadius: "10px", padding: "6px 8px", marginBottom: "8px", background: "rgba(127,127,127,.04)" },
			lane: { display: "flex", alignItems: "center", gap: "6px", height: "18px", cursor: "pointer" },
			laneLabel: { flex: "0 0 92px", fontSize: "10.5px", opacity: 0.78, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
			laneTrack: { position: "relative", flex: 1, height: "10px", background: "rgba(127,127,127,.12)", borderRadius: "5px" },
			timeBar: { position: "absolute", top: 0, height: "10px", borderRadius: "5px", opacity: 0.6 },
			tick: { position: "absolute", top: "1px", width: "2px", height: "8px", borderRadius: "1px" },
			argLine: { marginTop: "3px", fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: "11px", opacity: 0.78, whiteSpace: "pre-wrap", wordBreak: "break-word" },
			hint: { marginTop: "4px", fontSize: "11px", opacity: 0.55 },
			mono: { fontFamily: "ui-monospace, SFMono-Regular, monospace" },
			empty: { opacity: 0.6, fontSize: "12px", padding: "6px 2px" },
			note: { opacity: 0.6, fontSize: "11px", marginTop: "6px", wordBreak: "break-word" },
		};

		function clip(value, max) {
			const text = value === undefined || value === null ? "" : String(value);
			return text.length > max ? text.slice(0, max) + "\u2026" : text;
		}

		/**
		 * Shorten from the middle: a command's opening and its trailing arguments
		 * both carry meaning, so neither end may be the one that disappears.
		 */
		function clipMiddle(value, max) {
			const text = value === undefined || value === null ? "" : String(value);
			if (text.length <= max) return text;
			const head = Math.ceil((max - 1) * 0.65);
			const tail = Math.max(0, max - 1 - head);
			return text.slice(0, head) + "\u2026" + (tail ? text.slice(text.length - tail) : "");
		}

		/** Session ids are `session-<uuid>`: the prefix is the same for every one of them. */
		function shortId(id) {
			const text = String(id || "");
			return (text.indexOf("session-") === 0 ? text.slice(8) : text).slice(0, 8);
		}

		function iconOf(label) {
			const text = String(label || "");
			for (const pair of ICONS) if (text.indexOf(pair[0]) !== -1) return pair[1];
			return "\u{1F916}";
		}

		function ago(time, now) {
			if (!time || !now) return "";
			const delta = now - time;
			if (delta < 3000) return "刚刚";
			if (delta < 60000) return Math.round(delta / 1000) + " 秒前";
			if (delta < 3600000) return Math.round(delta / 60000) + " 分钟前";
			return Math.round(delta / 3600000) + " 小时前";
		}

		/** Concatenate the text blocks of one content array; never echo a live object. */
		function blockText(blocks) {
			if (!Array.isArray(blocks)) return "";
			const parts = [];
			for (const block of blocks) {
				if (!block || typeof block !== "object") continue;
				if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
				else if (block.type === "tool-result") parts.push(blockText(block.content));
				else if (block.type === "image") parts.push("[图片]");
			}
			return parts.filter(Boolean).join("\n").trim();
		}

		/**
		 * At most two argument lines naming what a human needs to recognise the call.
		 * A shell command keeps its head and tail, because the flags at the end are
		 * what distinguish one invocation from the next.
		 */
		function argPreview(raw) {
			if (typeof raw !== "string") return "";
			const text = raw.trim();
			try {
				const parsed = JSON.parse(text);
				if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
					const lines = [];
					for (const key of ["command", "file_path", "path", "pattern", "query", "url", "description", "content", "old_string", "prompt"]) {
						const value = parsed[key];
						if (typeof value !== "string" || !value) continue;
						const flat = value.replace(/\s+/g, " ").trim();
						lines.push(key + ": " + clipMiddle(flat, key === "command" ? 200 : 120));
						if (lines.length >= 2) break;
					}
					if (lines.length) return lines.join("\n");
				}
			} catch (error) { /* not JSON: fall through to the raw preview */ }
			return clipMiddle(text.replace(/\s+/g, " "), 180);
		}

		/** File paths a write-shaped tool call targets, for the card's produced-file line. */
		function pathsFrom(raw) {
			try {
				const parsed = JSON.parse(raw);
				const paths = [];
				for (const key of PATH_KEYS) if (parsed && typeof parsed[key] === "string" && parsed[key]) paths.push(parsed[key]);
				return paths;
			} catch (error) { return []; }
		}

		function sessionIdOf(props) {
			if (!props || typeof props !== "object") return undefined;
			const candidates = [props.sessionId, props.session && props.session.id, props.standard && props.standard.sessionId, props.params && props.params.sessionId, props.tab && props.tab.sessionId];
			for (const candidate of candidates) if (typeof candidate === "string" && candidate) return candidate;
			return undefined;
		}

		/**
		 * The child catalog of one session, across harness generations.
		 *
		 * 0.2 moved it into a projection (`projectionsBySession[id].values.subagentCatalog`)
		 * and left activity out of the entry, so it is derived from the live session status
		 * (falling back to the list row). 0.1.x kept a `subagentsByParent` catalog that
		 * already carried `activity`; that branch is what lets the same bundle mount on an
		 * older skeleton instead of silently showing an empty roster.
		 */
		function catalogOf(state, sessionId, statuses) {
			const projections = state && state.projectionsBySession;
			const snapshot = projections ? projections[sessionId] : undefined;
			if (snapshot === undefined) {
				const legacy = state && state.subagentsByParent ? state.subagentsByParent[sessionId] : undefined;
				if (legacy !== undefined) {
					const entries = Array.isArray(legacy.entries) ? legacy.entries.filter(entry => entry && entry.kind === "child") : [];
					return {state: legacy.state, error: legacy.error, entries: entries};
				}
			}
			const values = snapshot && snapshot.values || {};
			return {
				state: !snapshot ? "loading" : snapshot.state === "idle" ? (values.subagentCatalog === undefined ? "loading" : "ready") : snapshot.state,
				error: snapshot && snapshot.error,
				entries: (values.subagentCatalog || []).map(entry => ({...entry, kind: "child",
					activity: ((statuses && statuses.get(entry.id) || {}).running ?? ((state.byId || {})[entry.id] || {}).running) === true ? "running" : "inactive"})),
			};
		}
		/** The session the column is showing: 0.2 marks it via retention, 0.1.x via `current`. */
		function currentSessionId(state) {
			const row = Object.entries(state && state.byId || {}).find(([,summary]) => summary.retainedBy && summary.retainedBy.mainView > 0);
			if (row) return row[0];
			return state && typeof state.current === "string" ? state.current : undefined;
		}
		/**
		 * The navigation target for one child: a durable direct-parent address. RC5 admits
		 * `unknown`, so it is preserved for the child's own history to resolve; an external
		 * task owns no Session and therefore has no address.
		 */
		function subagentTarget(parentSessionId, entry) {
			if (entry.mode === "external") return undefined;
			return {
				parentSessionId: parentSessionId,
				childSessionId: entry.id,
				mode: entry.mode === "continuable" || entry.mode === "one-shot" ? entry.mode : "unknown",
			};
		}
		/** Open a child's full conversation, on either navigation surface. */
		function openTrajectory(ctx, parentSessionId, entry) {
			const address = subagentTarget(parentSessionId, entry);
			if (!address) return false;
			try {
				if (ctx.uiWorkspace !== undefined && typeof ctx.uiWorkspace.openSession === "function") { ctx.uiWorkspace.openSession(address); return true; }
			} catch (error) { /* fall through to the older surface */ }
			try {
				if (ctx.sessions !== undefined && typeof ctx.sessions.openSubagent === "function") { ctx.sessions.openSubagent(address); return true; }
			} catch (error) { /* navigation is a convenience: it never breaks the panel */ }
			return false;
		}

        function historyPageOf(result) {
            if (result && result.ok === false) throw new Error(result.error?.message || 'History request failed');
            return result && result.ok === true ? result.value : result;
        }
        function toolResultFailed(data) {
            return !!(data && (data.error || data.message && (data.message.isError || data.message.content && data.message.content[0] && data.message.content[0].isError)));
        }

		/** Map one durable session event to a trace row, or null when it is noise. */
		function rowOf(event) {
			const type = event && event.type;
			const data = event && event.data;
			let row;
			if (type === "subagent/descriptor") row = { kind: "meta", label: "子智能体声明", detail: clip([data && data.mode, data && data.label].filter(Boolean).join(" \u00b7 "), 140) };
			else if (type === "user/message") row = { kind: "task", label: "委派任务", detail: clip(blockText(data && data.content), 700) };
			else if (type === "turn/start") row = { kind: "turn", label: "轮次 " + String(data && data.turn != null ? data.turn : "?") + " 开始", detail: "" };
			else if (type === "turn/end") row = { kind: "end", label: "轮次 " + String(data && data.turn != null ? data.turn : "?") + " 结束", detail: clip(data && data.reason && data.reason.kind, 40) };
			else if (type === "tool/call") row = { kind: "tool", label: String((data && data.name) || "工具"), detail: argPreview(data && data.arguments) };
			else if (type === "tool/result") {
				const failed = toolResultFailed(data);
				row = {
					kind: failed ? "error" : "result",
					label: failed ? "工具错误" : "工具结果",
					detail: clip(blockText(data && data.message && data.message.content && data.message.content[0] && data.message.content[0].content) || blockText(data && data.message && data.message.content), 400),
				};
			} else if (type === "assistant/message") {
				const text = blockText(data && data.message && data.message.content);
				if (text) row = { kind: "say", label: "模型输出", detail: clip(text, 900), usage: data && data.usage ? { input: data.usage.inputTokens, output: data.usage.outputTokens } : undefined };
			}
			if (!row) return null;
			row.seq = Number(event.seq);
			row.time = event.time;
			return row;
		}

		/**
		 * Required browser services: the slot registry, the tab registry, the right
		 * column's own controller (revealing this tab), the Remote carrier with the
		 * Session namespace, the session list store, copy, and timers.
		 */
		const inject = ["slots", "locale", "sidebarRightTabs", "sidebarRight", "remote", "remote.session", "sessions", "timer", "uiWorkspace", "uiSession"];

		/**
		 * Client plugin body: register the tab type and its body, and reveal the tab
		 * when the current session gains subagents.
		 * @param ctx - client root context carrying the registries and the Remote face.
		 */
		function apply(ctx) {
            // The composition includes the maintained task workbench; avoid two competing panels.
            if (typeof ctx.get === "function" && ctx.get("betterSidebar")) return;
			/** Per-child observation, keyed by child session id; owned JSON only. */
			const store = { stats: {}, started: {}, aborts: {}, revealed: {}, observers: new Map(), disposed: false };
			ctx.effect(() => () => {
				store.disposed = true;
				for (const controller of Object.values(store.aborts)) controller.abort();
				store.observers.clear();
			}, "dsh-osteochondral-repair: stream lifetime");

			function bucketFor(childId) {
				if (!store.stats[childId]) {
					store.stats[childId] = { rows: [], turns: 0, toolCalls: 0, errors: 0, lastTool: "", lastArgs: "", lastSay: "", artifacts: [], live: false, stop: null, lastTime: 0, frames: 0, error: null, closed: false, window: TRACE_WINDOW, throughSeq: 0, oldestSeq: 0, hasMore: false, loadingOlder: false, olderError: null, spans: [], toolMarks: [] };
				}
				return store.stats[childId];
			}

			/**
			 * Activity intervals and tool marks, in absolute time.
			 *
			 * The timeline is drawn from these, so they are maintained where events are
			 * read rather than recomputed at render time: a turn opens on `turn/start`
			 * and closes on `turn/end` (a still-open turn is running), and every tool
			 * call leaves one mark at its own moment, carrying whether it failed.
			 */
			function markActivity(bucket, event) {
				const type = event.type;
				const time = typeof event.time === "number" ? event.time : undefined;
				if (type === "turn/start") {
					if (time !== undefined) bucket.spans.push({ start: time, end: null });
					return;
				}
				if (type === "turn/end") {
					for (let index = bucket.spans.length - 1; index >= 0; index -= 1) {
						if (bucket.spans[index].end === null) { if (time !== undefined) bucket.spans[index].end = time; break; }
					}
					return;
				}
				if (type === "tool/call") {
					if (time !== undefined) bucket.toolMarks.push({ time: time, name: String((event.data && event.data.name) || ""), error: false });
					if (bucket.toolMarks.length > MAX_ROWS) bucket.toolMarks.splice(0, bucket.toolMarks.length - MAX_ROWS);
					return;
				}
				if (type === "tool/result" && time !== undefined) {
					const failed = toolResultFailed(event.data);
					if (failed) for (let index = bucket.toolMarks.length - 1; index >= 0; index -= 1) {
						if (!bucket.toolMarks[index].error) { bucket.toolMarks[index].error = true; break; }
					}
				}
			}

			/** One card's honest state, from the last terminal reason the child recorded. */
			function stateOf(entry, bucket) {
				if (entry.mode === "external") return { label: "外部任务", color: QUIET };
				if (entry.activity === "running") return { label: "运行中", color: RUN };
				if (bucket && bucket.stop === "error") return { label: "失败", color: BAD };
				if (bucket && bucket.stop === "aborted") return { label: "已取消", color: QUIET };
				if (bucket && bucket.stop === "interrupted") return { label: "已中断", color: QUIET };
				if (bucket && bucket.stop === "blocked") return { label: "被拒绝", color: BAD };
				if (bucket && bucket.stop === "max-tokens") return { label: "被输出上限截断", color: BAD };
				if (bucket && bucket.errors > 0) return { label: "完成（含工具错误）", color: BAD };
				if (bucket && bucket.stop === "completed") return { label: "已完成", color: DONE };
				if (entry.mode === "continuable") return { label: "空闲（可续）", color: DONE };
				if (entry.mode === "unknown") return { label: "模式未知", color: QUIET };
				return { label: "已结束", color: DONE };
			}

			function applyRecord(bucket, record) {
				const event = record && record.type === "event" ? record.event : (record && record.event ? record.event : undefined);
				if (!event) return;
				const seq = Number(event.seq);
				if (!Number.isFinite(seq) || (bucket.latestSeq !== undefined && seq <= bucket.latestSeq)) return;
				bucket.latestSeq = seq;
				if (!bucket.oldestSeq || seq < bucket.oldestSeq) bucket.oldestSeq = seq;
				const type = event.type;
				const data = event.data;
				if (typeof event.time === "number" && event.time > bucket.lastTime) bucket.lastTime = event.time;
				markActivity(bucket, event);
				if (type === "turn/start") bucket.turns += 1;
				else if (type === "tool/call") {
					bucket.toolCalls += 1;
					bucket.lastTool = String((data && data.name) || bucket.lastTool);
					bucket.lastArgs = argPreview(data && data.arguments);
					if (WRITE_TOOLS.test(bucket.lastTool)) {
						for (const path of pathsFrom(data && data.arguments)) if (bucket.artifacts.indexOf(path) === -1) bucket.artifacts.push(path);
					}
				} else if (type === "tool/result") {
					if (toolResultFailed(data)) bucket.errors += 1;
				} else if (type === "assistant/message") {
					const text = blockText(data && data.message && data.message.content);
					if (text) bucket.lastSay = clip(text.replace(/\s+/g, " "), 260);
				} else if (type === "turn/end") bucket.stop = String((data && data.reason && data.reason.kind) || "");
				const row = rowOf(event);
				if (row) {
					bucket.rows.push(row);
					if (bucket.rows.length > MAX_ROWS) bucket.rows.splice(0, bucket.rows.length - MAX_ROWS);
				}
			}

			/**
			 * Page one window of older history into a child's bucket.
			 *
			 * The follow opening frame supplies `cursor` (the inclusive log cut) and
			 * `hasMore`, and every later page walks further back from the oldest seq we
			 * already hold. Older rows are prepended, deduplicated by seq, and the
			 * rendered window grows so the newly loaded history is actually visible.
			 */
			async function loadOlder(sessionId, entry, bucket) {
				if (bucket.loadingOlder) return;
				if (!ctx.remote || !ctx.remote.session || typeof ctx.remote.session.page !== "function") {
					bucket.olderError = "该版本不支持 session/page";
					return;
				}
				if (!bucket.throughSeq) {
					bucket.olderError = "尚未拿到日志切点，稍后再试";
					return;
				}
				bucket.loadingOlder = true;
				bucket.olderError = null;
				try {
					const address = { kind: "subagent", parentSessionId: sessionId, childSessionId: entry.id, mode: entry.mode };
					const result = await ctx.remote.session.page({ address: address, throughSeq: bucket.throughSeq, beforeSeq: bucket.oldestSeq || undefined, maxMessages: TRACE_WINDOW });
					const page = historyPageOf(result);
					const records = page && Array.isArray(page.records) ? page.records : [];
					const known = {};
					for (const row of bucket.rows) known[row.seq] = true;
					const older = [];
					for (const record of records) {
						const event = record && record.type === "event" ? record.event : (record && record.event ? record.event : undefined);
						if (!event) continue;
						const seq = Number(event.seq);
						if (Number.isFinite(seq) && (!bucket.oldestSeq || seq < bucket.oldestSeq)) bucket.oldestSeq = seq;
						if (known[seq]) continue;
						const row = rowOf(event);
						if (row) older.push(row);
					}
					older.sort((left, right) => left.seq - right.seq);
					if (older.length) {
						bucket.rows = older.concat(bucket.rows);
						bucket.oldestSeq = older[0].seq;
					}
					bucket.window += TRACE_WINDOW;
					bucket.hasMore = page ? page.hasMore === true : false;
					if (!older.length && !bucket.hasMore) bucket.olderError = "没有更早的事件了";
				} catch (error) {
					bucket.olderError = clip((error && error.message) || error, 160);
				} finally {
					bucket.loadingOlder = false;
				}
			}

			function streamKey(sessionId, entry) { return sessionId + "|" + entry.id + "|" + entry.mode; }

			/** Reopen one failed stream on demand; the slot budget applies as usual. */
			function retryStream(sessionId, entry) {
				const key = streamKey(sessionId, entry);
				delete store.started[key];
				const bucket = bucketFor(entry.id);
				bucket.error = null;
				startStreams(sessionId, [entry]);
			}

			/** Reconcile all mounted roster owners, enforcing a global stream budget. */
			function syncStreams() {
				const wanted = new Set();
				for (const {sessionId, entries} of store.observers.values()) {
					for (const entry of entries) {
						if (entry.mode !== "external" && wanted.size < MAX_STREAMS) wanted.add(streamKey(sessionId, entry));
					}
				}
				for (const [key, controller] of Object.entries(store.aborts)) if (!wanted.has(key)) controller.abort();
				for (const {sessionId, entries} of store.observers.values()) startStreams(sessionId, entries.filter(entry => wanted.has(streamKey(sessionId, entry))));
			}

			/** Open one durable event stream per catalog child, bounded and reversible. */
			function startStreams(sessionId, entries) {
				if (!sessionId || store.disposed) return;
				if (!ctx.remote || !ctx.remote.session || typeof ctx.remote.session.follow !== "function") return;
				for (const entry of entries) {
					if (entry.mode === "external") continue;
					const key = streamKey(sessionId, entry);
					if (store.started[key] || Object.keys(store.started).length >= MAX_STREAMS) continue;
					store.started[key] = true;
					const bucket = bucketFor(entry.id);
					bucket.closed = false;
					bucket.error = null;
					bucket.frames = 0;
					const controller = new AbortController();
					store.aborts[key] = controller;
					const run = async () => {
						try {
							const address = { kind: "subagent", parentSessionId: sessionId, childSessionId: entry.id, mode: entry.mode };
							const stream = ctx.remote.session.follow({ address: address, maxMessages: 150 }, controller.signal);
							for await (const frame of stream) {
								if (!frame) continue;
								bucket.frames += 1;
								if (frame.type === "snapshot") {
									bucket.live = true;
									bucket.throughSeq = Number(frame.cursor) || bucket.throughSeq;
									bucket.hasMore = frame.hasMore === true;
									const records = Array.isArray(frame.records) ? frame.records : [];
									for (const record of records) applyRecord(bucket, record);
									// A follow stream never ends on its own: a child that is not
									// running now would otherwise hold a slot until the tab closes.
									if (entry.activity !== "running") break;
								} else if (frame.type === "event") {
									bucket.live = true;
									applyRecord(bucket, frame);
								}
								if (bucket.frames > 8 * MAX_ROWS) break;
							}
						} catch (error) {
							if (!controller.signal.aborted && !store.disposed) bucket.error = clip((error && error.message) || error, 200);
						} finally {
							// Release both records: a continuable child that runs again must be
							// able to reopen, and the slot must return to the global budget.
							if (store.aborts[key] === controller) delete store.aborts[key];
							delete store.started[key];
							bucket.closed = true;
						}
					};
					run();
				}
			}

			function renderTrace(bucket, sessionId, entry) {
				if (!bucket) return React.createElement("div", { style: S.empty }, "读取过程流\u2026");
				if (bucket.error) return React.createElement("div", { style: S.empty },
					"过程流不可用：" + bucket.error,
					React.createElement("button", { style: Object.assign({}, S.btnSmall, { marginLeft: "6px" }), onClick: () => retryStream(sessionId, entry) }, "重试"));
				const rows = bucket.rows || [];
				if (!rows.length) return React.createElement("div", { style: S.empty }, bucket.closed ? "没有可读事件（会话可能为空）" : "等待事件\u2026");
				const window_ = Math.max(TRACE_WINDOW, bucket.window || TRACE_WINDOW);
				const visible = rows.slice(Math.max(0, rows.length - window_));
				const hidden = rows.length - visible.length;
				// "Load older" has two jobs: render history already held, and page one more
				// window from the durable log when the held rows run out.
				const canLoad = hidden > 0 || bucket.hasMore;
				const older = () => {
					if (hidden > 0) { bucket.window = window_ + TRACE_WINDOW; return; }
					loadOlder(sessionId, entry, bucket);
				};
				const head = React.createElement("div", { style: Object.assign({}, S.dim, { marginBottom: "4px", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }) },
					React.createElement("span", null, "显示 " + visible.length + " / 共 " + rows.length + " 条事件" + (bucket.closed ? " \u00b7 已结束" : " \u00b7 实时")),
					canLoad || bucket.loadingOlder
						? React.createElement("button", { style: S.btnSmall, disabled: bucket.loadingOlder, onClick: event => { if (event && event.stopPropagation) event.stopPropagation(); older(); } },
							bucket.loadingOlder ? "加载中\u2026" : (hidden > 0 ? "展开已载入的更早 " + Math.min(TRACE_WINDOW, hidden) + " 条" : "加载更早的事件"))
						: null,
					bucket.olderError ? React.createElement("span", { style: S.dim }, bucket.olderError) : null);
				return React.createElement("div", null,
					head,
					visible.map(row => {
						// A tool call needs both halves to be legible: which tool ran, and with
						// what arguments. Stacking them keeps the name from being swallowed by
						// a long command line.
						const body = row.kind === "tool"
							? React.createElement("div", { style: S.tbody },
								React.createElement("span", { style: S.chipTool }, row.label),
								row.detail ? React.createElement("div", { style: S.argLine }, row.detail) : null)
							: React.createElement("span", { style: S.tbody },
								row.detail || row.label,
								row.usage ? React.createElement("span", { style: S.dim }, "  " + row.usage.input + "\u2192" + row.usage.output + " tok") : null);
						return React.createElement("div", { key: row.seq, style: S.trow },
							React.createElement("span", { style: Object.assign({}, S.tkind, { color: KIND_COLOR[row.kind] || "inherit" }) }, KIND_LABEL[row.kind] || row.kind),
							body);
					}));
			}

			/**
			 * The parallel view: one lane per subagent over a shared time axis.
			 *
			 * A card list answers "what is each child doing"; this answers "who ran at
			 * the same time, in what order, and where did one stall" — which is the
			 * question a multi-agent run actually raises. Bars are closed turns (or the
			 * still-open one, drawn to now) and ticks are individual tool calls; a click
			 * expands that child's card rather than navigating away.
			 */
			function renderTimeline(entries, now, open, setOpen) {
				let from = 0;
				let to = 0;
				let any = false;
				const lanes = entries.map(entry => {
					const bucket = store.stats[entry.id];
					const spans = [];
					const marks = [];
					if (bucket) {
						for (const span of bucket.spans || []) {
							const end = span.end === null ? now : span.end;
							spans.push({ start: span.start, end: end });
							if (!any || span.start < from) from = span.start;
							if (!any || end > to) to = end;
							any = true;
						}
						for (const mark of bucket.toolMarks || []) {
							marks.push(mark);
							if (!any || mark.time < from) from = mark.time;
							if (!any || mark.time > to) to = mark.time;
							any = true;
						}
					}
					return { entry: entry, bucket: bucket, spans: spans, marks: marks };
				});
				if (!any) return null;
				const windowMs = Math.max(2000, to - from);
				const pct = time => Math.max(0, Math.min(100, ((time - from) / windowMs) * 100));
				const barWidth = span => Math.max(0.8, ((span.end - span.start) / windowMs) * 100);
				return React.createElement("div", { style: S.timeline },
					React.createElement("div", { style: Object.assign({}, S.dim, { display: "flex", justifyContent: "space-between", marginBottom: "2px" }) },
						React.createElement("span", null, "并行时间线 \u00b7 " + lanes.length + " 个子智能体"),
						React.createElement("span", null, ago(from, now) + " \u2192 现在")),
					lanes.map(lane => {
						const summary = lane.bucket && lane.bucket.lastSay;
						const label = lane.entry.label || shortId(lane.entry.id);
						const state = stateOf(lane.entry, lane.bucket);
						return React.createElement("div", { key: lane.entry.id, style: S.lane, title: summary || label,
							onClick: () => setOpen(open === lane.entry.id ? null : lane.entry.id) },
							React.createElement("span", { style: S.laneLabel }, iconOf(label) + " " + label),
							React.createElement("div", { style: S.laneTrack },
								lane.spans.map((span, index) => React.createElement("div", { key: "s" + index, style: Object.assign({}, S.timeBar, { left: pct(span.start) + "%", width: barWidth(span) + "%", background: state.color }) })),
								lane.marks.map((mark, index) => React.createElement("div", { key: "m" + index, title: mark.name, style: Object.assign({}, S.tick, { left: pct(mark.time) + "%", background: mark.error ? BAD : RUN }) }))));
					}));
			}

			/** Presentational roster over one resolved catalog; owns only card expansion. */
			function Roster(props) {
				const sessionId = props.sessionId;
				const entries = props.entries;
				const byId = props.byId;
				const catalog = props.catalog;
				const source = props.source;
				const state = React.useState(null);
				const open = state[0];
				const setOpen = state[1];
				const force = React.useReducer(value => value + 1, 0)[1];
				const observer = React.useRef(null);
				const signature = entries.map(entry => entry.id + ":" + entry.mode + ":" + entry.activity).join(",");

				React.useEffect(() => { if (sessionId) ctx.sessions.refreshProjections(sessionId).catch(() => {}); }, [sessionId]);
				// Each mounted roster publishes what it wants watched; one reconciler then
				// enforces the budget across every roster instead of per mount.
				React.useEffect(() => {
					if (!observer.current) observer.current = {};
					store.observers.set(observer.current, { sessionId: sessionId, entries: entries });
					syncStreams();
					return () => {
						store.observers.delete(observer.current);
						syncStreams();
					};
				}, [sessionId, signature]);
				React.useEffect(() => {
					const stop = ctx.interval(() => force(), 800);
					return () => { if (typeof stop === "function") stop(); };
				}, []);

				const now = Date.now();
				const running = entries.filter(entry => entry.activity === "running").length;
				const head = React.createElement("div", { style: S.bar },
					React.createElement("span", { style: S.title }, "骨软骨修复子智能体"),
					React.createElement("span", { style: S.dim }, entries.length + " 个" + (running ? " \u00b7 " + running + " 运行中" : "")),
					React.createElement("button", { style: S.btn, onClick: () => { if (sessionId) ctx.sessions.refreshProjections(sessionId).then(force).catch(() => force()); } }, "刷新"));

				const body = entries.length === 0
					? React.createElement("div", { style: S.empty }, catalog && catalog.state === "loading" ? "读取子智能体名册\u2026" : "当前会话还没有子智能体。主智能体委派任务后，这里会实时出现它的过程与产出。")
					: entries.map(entry => {
						const bucket = store.stats[entry.id];
						const summary = byId[entry.id];
						const label = entry.label || (summary && summary.displayTitle) || shortId(entry.id);
						const isOpen = open === entry.id;
						const state = stateOf(entry, bucket);
						return React.createElement("div", { key: entry.id, style: Object.assign({}, S.card, isOpen ? S.cardOpen : null) },
							React.createElement("div", { style: Object.assign({}, S.row, { cursor: "pointer" }), onClick: () => setOpen(isOpen ? null : entry.id) },
								React.createElement("span", { style: Object.assign({}, S.dot, { background: state.color }) }),
								React.createElement("span", { style: S.label }, iconOf(label) + " " + label),
								React.createElement("span", { style: Object.assign({}, S.dim, { marginLeft: "auto", whiteSpace: "nowrap" }) },
									state.label,
									isOpen ? " \u25be" : " \u25b8")),
							React.createElement("div", { style: Object.assign({}, S.row, { marginTop: "4px", flexWrap: "wrap" }) },
								bucket && bucket.lastTool ? React.createElement("span", { style: S.chip }, bucket.lastTool) : null,
								// The panel is a preview: the child's own conversation is the
								// authoritative record, and this is the way into it.
								entry.mode === "external" ? null : React.createElement("button", {
									style: Object.assign({}, S.btnSmall, { marginLeft: "auto" }),
									title: "在会话区打开这个子智能体的完整轨迹",
									onClick: event => {
										if (event && event.stopPropagation) event.stopPropagation();
										openTrajectory(ctx, sessionId, entry);
									},
								}, "\u2197 完整轨迹"),
								React.createElement("span", { style: Object.assign({}, S.dim, { whiteSpace: "nowrap", marginLeft: entry.mode === "external" ? "auto" : undefined }) },
									(bucket ? bucket.toolCalls + " 次工具 \u00b7 " + bucket.turns + " 轮" + (bucket.errors ? " \u00b7 " + bucket.errors + " 错" : "") : "等待数据") +
									(bucket && bucket.lastTime ? " \u00b7 " + ago(bucket.lastTime, now) : (summary && summary.updatedAt ? " \u00b7 " + ago(summary.updatedAt, now) : "")))),
							bucket && bucket.lastArgs ? React.createElement("div", { style: S.argLine }, bucket.lastArgs) : null,
							bucket && bucket.lastSay ? React.createElement("div", { style: S.say }, bucket.lastSay) : null,
							bucket && bucket.artifacts.length ? React.createElement("div", { style: S.arts }, "产出 " + bucket.artifacts.length + " 个: " + bucket.artifacts.join("  \u00b7  ")) : null,
							!isOpen && bucket && bucket.rows.length ? React.createElement("div", { style: S.hint }, "点开看 " + bucket.rows.length + " 条过程") : null,
							isOpen ? React.createElement("div", { style: S.trace }, entry.mode === "external" ? "外部任务由外部系统执行，没有可读取的子会话过程。" : renderTrace(bucket, sessionId, entry)) : null);
					});

				const foot = React.createElement("div", { style: S.note },
					"会话 " + shortId(sessionId) + " \u00b7 名册 " + source +
					" \u00b7 轨迹 " + (ctx.remote && ctx.remote.session && typeof ctx.remote.session.follow === "function" ? "session/follow" : "不可用") +
					(catalog && catalog.error ? " \u00b7 " + clip(catalog.error.message || catalog.error, 120) : ""));

				const notes = catalog && catalog.parentAvailable === false ? React.createElement("div", { style: S.note }, "父会话当前不可用；名册来自持久化记录。") : null;
				const timeline = entries.length > 0 ? renderTimeline(entries, now, open, setOpen) : null;

				return React.createElement("div", { style: S.wrap }, head, timeline, body, notes, foot);
			}

			/** Both seats read the public RC2 Session Controller store. */
            function HookPanel(props) { return React.createElement(StorePanel, props); }

			/** Variant that reads the session list store directly, for a body without the standard feed. */
			function StorePanel(props) {
				const list = ctx.sessions && ctx.sessions.list ? ctx.sessions.list : undefined;
				const subscribe = React.useCallback(callback => {
					try {
						const dispose = list && typeof list.subscribe === "function" ? list.subscribe(callback) : undefined;
						return typeof dispose === "function" ? dispose : () => {};
					} catch (error) { return () => {}; }
				}, [list]);
				const read = React.useCallback(() => {
					try {
						if (list && typeof list.getSnapshot === "function") return list.getSnapshot();
					} catch (error) { /* fall through to the absent snapshot */ }
					return undefined;
				}, [list]);
				const state = React.useSyncExternalStore(subscribe, read, read);
				const sessionId = sessionIdOf(props) || currentSessionId(state);
				const statuses = React.useSyncExternalStore(ctx.uiSession.sessionStatus.subscribe, ctx.uiSession.sessionStatus.getSnapshot, ctx.uiSession.sessionStatus.getSnapshot);
				const byId = state && state.byId ? state.byId : {};
				const catalog = catalogOf(state, sessionId, statuses);
				const entries = catalog && Array.isArray(catalog.entries) ? catalog.entries.filter(entry => entry && entry.kind === "child") : [];
				return React.createElement(Roster, { sessionId: sessionId, catalog: catalog, entries: entries, byId: byId, source: list ? "sessions.list" : "服务不可用" });
			}

			/** Dispatch on the standard feed without changing this component's own hook order. */
			function Panel(props) {
				if (props && typeof props.useSessions === "function") return React.createElement(HookPanel, props);
				return React.createElement(StorePanel, props);
			}

			ctx.effect(() => ctx.sidebarRightTabs.register({
				id: ID,
				kind: KIND,
				title: () => "骨软骨修复子智能体",
				guide: [{ id: "subagents", order: 60, title: () => "骨软骨修复子智能体", description: () => "实时查看每个领域子智能体的过程流与产出" }],
			}), "dsh-osteochondral-repair: subagent tab type");

			ctx.effect(() => ctx.locale.register(NS, {
				zh: { tab: "骨软骨修复子智能体" },
				en: { tab: "Osteochondral subagents" },
			}), "dsh-osteochondral-repair: dictionaries");

			ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
				name: "sidebar.right.pane.tab",
				key: ID,
				locale: NS,
			}, Panel)), "dsh-osteochondral-repair: subagent tab body");

			/**
			 * Reveal the tab when the current session gains subagents.
			 *
			 * This cannot live in the panel: a closed tab is an unmounted body, so
			 * nothing of ours would be watching when the first delegation starts.
			 * The session list store is the always-live fact source instead, and the
			 * transition empty -> populated is what opens the column, so closing the
			 * tab by hand is respected until the next delegation arrives.
			 */
			ctx.effect(() => {
				const list = ctx.sessions && ctx.sessions.list ? ctx.sessions.list : undefined;
				if (!list || typeof list.subscribe !== "function") return () => {};
				let attemptedParent;
                const reveal = () => {
					try {
						const state = typeof list.getSnapshot === "function" ? list.getSnapshot() : undefined;
						const parentId = currentSessionId(state);
						if (!parentId) return;
                        if (attemptedParent !== parentId) {
                            attemptedParent = parentId;
                            ctx.sessions.refreshProjections(parentId).catch(() => {});
                        }
						const catalog = catalogOf(state, parentId, ctx.uiSession.sessionStatus.getSnapshot());
						const populated = !!(catalog && Array.isArray(catalog.entries) && catalog.entries.some(entry => entry && entry.kind === "child"));
						const wasPopulated = store.revealed[parentId] === true;
						store.revealed[parentId] = populated;
						if (!populated || wasPopulated) return;
						if (ctx.sidebarRight && typeof ctx.sidebarRight.openTab === "function") ctx.sidebarRight.openTab(KIND);
					} catch (error) { /* revealing is a convenience: it never breaks the panel */ }
				};
				const dispose = list.subscribe(reveal);
				reveal();
				return () => { if (typeof dispose === "function") dispose(); };
			}, "dsh-osteochondral-repair: reveal on delegation");
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
