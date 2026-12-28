import { analyzeFsm } from './fsmLint.js'

// The Worker has no storage or network access paths. Its input is the semantic
// portion of one board, excluding notes, presentation and version history.
self.onmessage = ({ data: { job, current, previous } }) => {
  try {
    self.postMessage({ job, issues: analyzeFsm(JSON.parse(current), previous && JSON.parse(previous)) })
  } catch {
    self.postMessage({ job, failed: true })
  }
}
