// An offline, text-only lexer. Preview tokens are rendered as text nodes,
// including expressions copied verbatim from an untrusted project.
const words = (list) => new Set(list.trim().split(/\s+/))
const types = words(`
  bit byte chandle const enum event genvar input inout int integer interconnect
  localparam logic longint nettype output parameter real realtime ref reg
  shortint shortreal signed string struct supply0 supply1 time tri tri0 tri1
  triand trior trireg type typedef union unsigned uwire var virtual void wand wire wor
`)
const statements = words(`
  accept_on alias always always_comb always_ff always_latch and assert assign assume
  automatic before begin bind bins binsof break buf bufif0 bufif1 case casex casez
  cell checker class clocking cmos config constraint context continue cover covergroup
  coverpoint cross deassign default defparam design disable dist do edge else end
  endcase endchecker endclass endclocking endconfig endfunction endgenerate endgroup
  endinterface endmodule endpackage endprimitive endprogram endproperty endspecify
  endsequence endtable endtask eventually expect export extends extern final
  first_match for force foreach forever fork forkjoin function generate global highz0
  highz1 if iff ifnone ignore_bins illegal_bins implements implies import incdir include
  initial inside instance interface intersect join join_any join_none large let liblist
  library local macromodule matches medium modport module nand negedge new nexttime
  nmos nor noshowcancelled not notif0 notif1 null or package packed pmos posedge
  primitive priority program property protected pull0 pull1 pulldown pullup
  pulsestyle_ondetect pulsestyle_onevent pure rand randc randcase randsequence rcmos
  reject_on release repeat restrict return rnmos rpmos rtran rtranif0 rtranif1
  s_always s_eventually s_nexttime s_until s_until_with scalared sequence
  showcancelled small soft solve specify specparam static strong strong0 strong1 super
  sync_accept_on sync_reject_on table tagged task this throughout timeprecision
  timeunit tran tranif0 tranif1 unique unique0 until until_with untyped use vectored
  wait wait_order weak weak0 weak1 while wildcard with within xnor xor
`)

export function isVerilogKeyword(name) {
  return types.has(name) || statements.has(name)
}

// Sticky patterns only inspect the current cursor, so failed matches cannot
// skip ahead through a malformed condition. Based numbers precede decimal ones.
const identifier = /[a-zA-Z_][a-zA-Z_0-9$]*/y
const symbolic = /^[A-Z_][A-Z_0-9$]*$/
const special = /[`$][a-zA-Z_][a-zA-Z_0-9$]*/y
const based = /(?:\d[\d_]*[ \t]*)?'[sS]?[hHbBoOdD][ \t]*[\da-fA-FxXzZ?_]+|'[01xXzZ]/y
const decimal = /\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?[\d_]+)?(?:step|[munpf]?s)?/y
const operator =
  /===|!==|==\?|!=\?|>>>|<<<|\|->|\|=>|&&|\|\||<<|>>|\*\*|~[&|^]|\^~|->|[!<>=]=|[+*/%<>=&|~!^?@#'-]/y
const plain = /\s+|\\\S+|./suy

function read(pattern, line, index) {
  pattern.lastIndex = index
  return pattern.exec(line)?.[0]
}

export function highlightVerilog(code) {
  let blockComment = false
  let continuedString = false
  return code.split('\n').map((line) => {
    const tokens = []
    let i = 0
    function emit(kind, text) {
      const prior = tokens.at(-1)
      if (kind === 'plain' && prior?.kind === 'plain') prior.text += text
      else tokens.push({ kind, text })
      i += text.length
    }
    if (!line) continuedString = false
    while (i < line.length) {
      if (blockComment || (!continuedString && line.startsWith('/*', i))) {
        const end = line.indexOf('*/', blockComment ? i : i + 2)
        blockComment = end < 0
        emit('comment', line.slice(i, blockComment ? line.length : end + 2))
      } else if (!continuedString && line.startsWith('//', i)) {
        tokens.push({ kind: 'comment', text: line.slice(i), lineComment: true })
        break
      } else if (continuedString || line[i] === '"') {
        let end = continuedString ? i : i + 1
        continuedString = false
        while (end < line.length) {
          const char = line[end++]
          if (char === '"') break
          if (char === '\\') {
            continuedString = end === line.length || (end === line.length - 1 && line[end] === '\r')
            end++
          }
        }
        emit('string', line.slice(i, end))
      } else {
        const word = read(identifier, line, i)
        if (word) {
          if (types.has(word)) emit('type', word)
          else if (statements.has(word)) emit('statement', word)
          else emit(symbolic.test(word) ? 'constant' : 'plain', word)
          continue
        }
        const number = read(based, line, i) || read(decimal, line, i)
        const macro = read(special, line, i)
        const op = read(operator, line, i)
        if (number) emit('number', number)
        else if (macro) emit('preproc', macro)
        else if (op) emit('operator', op)
        else emit('plain', read(plain, line, i))
      }
    }
    return tokens
  })
}
