const angles = { right: 0, bottom: 90, left: 180, top: 270 }
const reverse = (angle) => (angle + 180) % 360
const key = (root, p) => root + ':' + p.x + ',' + p.y

function direction(p, next) {
  if (next.x !== p.x) return next.x > p.x ? 0 : 180
  if (next.y !== p.y) return next.y > p.y ? 90 : 270
}

// At a T use the arm without an opposite neighbour. A merge points into
// the trunk and a fork points away. Index only the runs belonging to each
// shared port, so unrelated wires crossing the same point cannot affect it.
export function junctionMarkers(edges, junctions) {
  const arms = new Map()
  function add(root, points, atStart) {
    const p = atStart ? points[0] : points.at(-1)
    const side = direction(p, atStart ? points[1] : points.at(-2))
    if (side === undefined) return
    const id = key(root, p)
    if (!arms.has(id)) arms.set(id, new Set())
    arms.get(id).add(side)
  }
  for (const e of edges) {
    if (e.junctionKey) add(e.junctionKey, e.points, true)
    if (e.mergeKey) add(e.mergeKey, e.points, false)
  }
  for (const j of junctions) {
    if (j.rootKey) add(j.rootKey, j.points, !j.incoming)
  }
  return junctions.map((j) => {
    let side = angles[j.branchSide]
    // With branches on both sides of the owner, the unpaired arm at
    // its own T leads to the owner rather than to a branch.
    let outward = j.trunkAtOwner && !j.rootKey ? !!j.incoming : !j.incoming
    if (side === undefined) {
      const stem = direction(j, j.incoming ? j.points[1] : j.points.at(-2))
      const branches = arms.get(key(j.rootKey ?? j.key, j))
      // If the two branches oppose one another (or form a cross), use
      // the shared stem, which carries flow in the opposite sense.
      side = branches && [...branches].find((a) => a !== reverse(stem) && !branches.has(reverse(a)))
      if (side === undefined) {
        side = stem ?? reverse(angles[j.side])
        outward = !!j.incoming
      }
    }
    return { angle: outward ? side : reverse(side), outward }
  })
}
