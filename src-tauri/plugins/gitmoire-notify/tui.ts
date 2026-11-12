import { spawn } from "node:child_process"
import { Plugin } from "@opencode/plugin/tui"

type Kind = "done" | "waiting" | "blocked" | "info"

const callsign = process.env.GITMOIRE_AGENT ?? ""
const run = process.env.GITMOIRE_RUN ?? ""
const cli = process.env.GITMOIRE_CLI ?? ""

function report(kind: Kind, text: string) {
  if (!callsign || !run) return
  try {
    const child = spawn(cli || "gitmoire", ["_agent", "notify", "--to", "user", "--status", kind, text], {
      stdio: "ignore",
      windowsHide: true,
    })
    child.on("error", () => {})
    child.unref()
  } catch {}
}

function sessionIDOf(event: unknown): string {
  const data = (event as { data?: Record<string, unknown> })?.data ?? {}
  return String(data.sessionID ?? data.sessionId ?? "")
}

function statusOf(event: unknown): string {
  const data = (event as { data?: Record<string, any> })?.data ?? {}
  return String(data.status?.type ?? "")
}

export default Plugin.define({
  id: "gitmoire-notify",
  setup(context) {
    if (!callsign || !run) return () => {}

    const busy = new Set<string>()
    let seenWork = false
    let lastKind: Kind | null = null

    function emit(kind: Kind, text: string) {
      if (kind === lastKind && kind !== "waiting" && kind !== "blocked") return
      lastKind = kind
      report(kind, text)
    }

    function working(sessionID: string) {
      if (!sessionID) return
      seenWork = true
      const idle = busy.size === 0
      busy.add(sessionID)
      if (idle) emit("info", "Working")
    }

    function idle(sessionID: string) {
      if (!sessionID) return
      busy.delete(sessionID)
      if (seenWork && busy.size === 0) emit("done", "Finished this turn")
    }

    const offStatus = context.data.on("session.status", (event) => {
      const sessionID = sessionIDOf(event)
      const status = statusOf(event)
      if (status === "busy" || status === "retry") working(sessionID)
      else if (status === "idle") idle(sessionID)
    })

    const offIdle = context.data.on("session.idle", (event) => {
      idle(sessionIDOf(event))
    })

    const offPermission = context.data.on("permission.asked", (event) => {
      const sessionID = sessionIDOf(event)
      const data = (event as { data?: Record<string, unknown> }).data ?? {}
      const detail = String(data.message ?? data.action ?? "approve a tool call")
      if (!sessionID) return
      seenWork = true
      busy.add(sessionID)
      emit("waiting", `Needs you: ${detail}`)
    })

    const offReplied = context.data.on("permission.replied", (event) => {
      working(sessionIDOf(event))
    })

    const offStarted = context.data.on("session.execution.started", (event) => {
      working(sessionIDOf(event))
    })

    const offSucceeded = context.data.on("session.execution.succeeded", (event) => {
      idle(sessionIDOf(event))
    })

    const offFailed = context.data.on("session.execution.failed", (event) => {
      const sessionID = sessionIDOf(event)
      busy.delete(sessionID)
      seenWork = true
      emit("blocked", "OpenCode reported an error — check the terminal")
    })

    const offInterrupted = context.data.on("session.execution.interrupted", (event) => {
      idle(sessionIDOf(event))
    })

    return () => {
      offStatus()
      offIdle()
      offPermission()
      offReplied()
      offStarted()
      offSucceeded()
      offFailed()
      offInterrupted()
    }
  },
})
