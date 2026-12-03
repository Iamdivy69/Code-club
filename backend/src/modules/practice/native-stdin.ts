import { isCArray } from './c-arrays.js';
import type { NativeLanguage, Value, ValueType } from './drivers.js';

const nullTreeValue = 2_147_483_648;

// Numeric tokens end at a newline. A string starts with its byte length as a
// numeric token, followed by exactly that many UTF-8 bytes. Arrays start with
// their element count and recursively encode each element in order.
function write(value: Value, tokens: string[]) {
  if (Array.isArray(value)) {
    tokens.push(value.length + '\n');
    for (const item of value) write(item, tokens);
  } else if (typeof value === 'string') {
    tokens.push(Buffer.byteLength(value) + '\n', value);
  } else {
    tokens.push((value === null ? nullTreeValue : typeof value === 'boolean' ? Number(value) : value) + '\n');
  }
}

const javaReader = `
  private static final java.io.InputStream input = new java.io.BufferedInputStream(System.in, 65536);
  private static int byteValue() {
    try {
      int value = input.read();
      if (value < 0) throw new IllegalStateException("Incomplete judge input");
      return value;
    } catch (java.io.IOException error) { throw new IllegalStateException(error); }
  }
  private static String number() {
    StringBuilder token = new StringBuilder();
    for (int ch; (ch = byteValue()) != 10;) token.append((char) ch);
    return token.toString();
  }
  static long longValue() { return Long.parseLong(number()); }
  static int intValue() { return (int) longValue(); }
  static double doubleValue() { return Double.parseDouble(number()); }
  static String text() {
    byte[] bytes = new byte[intValue()];
    for (int i = 0; i < bytes.length; i++) bytes[i] = (byte) byteValue();
    return new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
  }`;

const cReader = `
static int _practice_read_byte(void) {
  int value = getchar();
  if (value == EOF) exit(1);
  return value;
}
static void _practice_read_number(char *token) {
  for (int i = 0; i < 63; i++) {
    int ch = _practice_read_byte();
    if (ch == 10) { token[i] = 0; return; }
    token[i] = (char) ch;
  }
  exit(1);
}
static long long _practice_read_long(void) {
  char token[64];
  _practice_read_number(token);
  return strtoll(token, NULL, 10);
}
static double _practice_read_double(void) {
  char token[64];
  _practice_read_number(token);
  return strtod(token, NULL);
}
static void *_practice_read_alloc(size_t count, size_t size) {
  void *data = calloc(count ? count : 1, size);
  if (!data) exit(1);
  return data;
}
static char *_practice_read_text(void) {
  size_t size = (size_t) _practice_read_long();
  char *text = _practice_read_alloc(size + 1, sizeof(char));
  if (fread(text, 1, size, stdin) != size) exit(1);
  return text;
}`;

const cppReader = `
  int byteValue() {
    int value = std::getchar();
    if (value == EOF) throw std::runtime_error("Incomplete judge input");
    return value;
  }
  std::string number() {
    std::string token;
    for (int ch; (ch = byteValue()) != 10;) token.push_back(static_cast<char>(ch));
    return token;
  }
  long long longValue() { return std::strtoll(number().c_str(), nullptr, 10); }
  int intValue() { return static_cast<int>(longValue()); }
  double doubleValue() { return std::strtod(number().c_str(), nullptr); }
  std::string text() {
    std::string value(intValue(), char(0));
    if (!value.empty() && std::fread(&value[0], 1, value.size(), stdin) != value.size()) {
      throw std::runtime_error("Incomplete judge input");
    }
    return value;
  }
  template<class T, class Read> std::vector<T> array(Read read) {
    std::vector<T> values(intValue());
    for (T& value : values) value = read();
    return values;
  }`;

type WireType = ValueType | 'Integer' | 'Integer[]' | 'long[]';
const readNodes = {
  java: { ListNode: 'PracticeList.build', TreeNode: 'PracticeTree.build', GraphNode: 'PracticeGraph.build' },
  cpp: { ListNode: 'practice_nodes::list', TreeNode: 'practice_nodes::tree', GraphNode: 'practice_graph::build' },
  c: { ListNode: '_practice_list', TreeNode: '_practice_tree', GraphNode: '_practice_graph' },
} as const;

export class NativeStdin {
  private readonly javaArrays = new Map<WireType, string>();

  constructor(private readonly language: NativeLanguage, private readonly tokens: string[]) {}

  value(value: Value) { write(value, this.tokens); }

  prelude() {
    if (this.language === 'c') return cReader;
    if (this.language === 'cpp') return 'namespace practice_input {\n' + cppReader + '\n}\n';
    return 'class PracticeInput {\n' + javaReader + '\n' + [...this.javaArrays.values()].join('\n') + '\n}\n';
  }

  expression(type: WireType): string {
    const java = this.language === 'java';
    if (this.language === 'c') {
      const integer = '_practice_read_long()';
      switch (type) {
        case 'int': return '(int) ' + integer;
        case 'uint32': return '(uint32_t) ' + integer;
        case 'long': return integer;
        case 'double': return '_practice_read_double()';
        case 'bool': return integer + ' != 0';
        case 'string': return '_practice_read_text()';
        case 'char': return '(_practice_read_long() == 1 ? (char) _practice_read_byte() : (exit(1), 0))';
        default: throw new Error('Unsupported C input token: ' + type);
      }
    }

    const reader = java ? 'PracticeInput.' : 'practice_input::';
    switch (type) {
      case 'int': case 'uint32': return type === 'uint32' && !java ? 'static_cast<uint32_t>(' + reader + 'longValue())' : reader + 'intValue()';
      case 'long': return reader + 'longValue()';
      case 'double': return reader + 'doubleValue()';
      case 'bool': return reader + 'intValue() != 0';
      case 'string': return reader + 'text()';
      case 'char': return reader + 'text()' + (java ? '.charAt(0)' : '[0]');
      case 'Integer': return 'nullableInt()'; // Used only inside PracticeInput.
      case 'ListNode': return readNodes[this.language].ListNode + '(' + this.expression('int[]') + ')';
      case 'TreeNode': return readNodes[this.language].TreeNode + '(' + this.expression(java ? 'Integer[]' : 'long[]') + ')';
      case 'GraphNode': return readNodes[this.language].GraphNode + '(' + this.expression('int[][]') + ')';
      default: {
        const inner = type.slice(0, -2) as WireType;
        const read = this.expression(inner);
        if (!java) return reader + 'array<' + cppWireType(inner) + '>([] { return ' + read + '; })';
        const name = 'read' + type.replaceAll('[]', 'Array');
        if (!this.javaArrays.has(type)) {
          const javaType = type.replace('string', 'String');
          if (inner === 'Integer') {
            this.javaArrays.set('Integer', '  static Integer nullableInt() { long value = longValue(); return value == ' + nullTreeValue + 'L ? null : (int) value; }');
          }
          this.javaArrays.set(type, '  static ' + javaType + ' ' + name + '() {\n    ' + javaType + ' values = new ' +
            javaType.replace('[]', '[intValue()]') + ';\n    for (int i = 0; i < values.length; i++) values[i] = ' + read + ';\n    return values;\n  }');
        }
        return reader + name + '()';
      }
    }
  }

  bind(type: ValueType, value: Value, name: string, declaredType: string, writeInput: boolean) {
    if (writeInput) this.value(value);
    if (this.language === 'c') return this.bindC(type, name, declaredType);
    return { declarations: [declaredType + ' ' + name + ' = ' + this.expression(type) + ';'], pass: [name] };
  }

  private bindC(type: ValueType, name: string, declaredType: string): { declarations: string[]; pass: string[] } {
    if (type === 'TreeNode' || type === 'ListNode') {
      const values = name + '_values';
      const row = this.cArray(type === 'TreeNode' ? 'long' : 'int', values, false);
      row.declarations.push(type + '* ' + name + ' = ' + readNodes.c[type] + '(' + row.pass.join(', ') + ');');
      return { declarations: row.declarations, pass: [name] };
    }
    if (type === 'GraphNode' || type === 'ListNode[]') {
      const rows = this.cArray('int', name + '_rows', true);
      const [items, size, widths] = rows.pass;
      if (type === 'GraphNode') {
        rows.declarations.push('Node* ' + name + ' = _practice_graph(' + rows.pass.join(', ') + ');');
        return { declarations: rows.declarations, pass: [name] };
      }
      rows.declarations.push('ListNode** ' + name + ' = _practice_read_alloc(' + size + ', sizeof(*' + name + '));',
        'for (int i = 0; i < ' + size + '; i++) ' + name + '[i] = _practice_list(' + items + '[i], ' + widths + '[i]);');
      return { declarations: rows.declarations, pass: [name, size!] };
    }
    if (isCArray(type)) return this.cArray(type.startsWith('int') ? 'int' : 'string', name, type.endsWith('[][]'));
    return { declarations: [(type === 'string' ? 'char*' : declaredType) + ' ' + name + ' = ' + this.expression(type) + ';'], pass: [name] };
  }

  private cArray(type: 'int' | 'long' | 'string', name: string, matrix: boolean) {
    const element = type === 'string' ? 'char*' : type === 'long' ? 'long long' : 'int';
    const size = name + '_size';
    const widths = name + '_widths';
    const allocate = (n: string, target: string) => '_practice_read_alloc(' + n + ', sizeof(*' + target + '));';
    const read = this.expression(type);
    const declarations = ['int ' + size + ' = ' + this.expression('int') + ';'];
    if (!matrix) {
      declarations.push(element + '* ' + name + ' = ' + allocate(size, name),
        'for (int i = 0; i < ' + size + '; i++) ' + name + '[i] = ' + read + ';');
      return { declarations, pass: [name, size] };
    }
    const row = name + '[i]';
    const width = widths + '[i]';
    declarations.push(element + '** ' + name + ' = ' + allocate(size, name),
      'int* ' + widths + ' = ' + allocate(size, widths), 'for (int i = 0; i < ' + size + '; i++) {',
      '  ' + width + ' = ' + this.expression('int') + ';', '  ' + row + ' = ' + allocate(width, row),
      '  for (int j = 0; j < ' + width + '; j++) ' + row + '[j] = ' + read + ';', '}');
    return { declarations, pass: [name, size, widths] };
  }
}

function cppWireType(type: WireType): string {
  switch (type) {
    case 'long': return 'long long';
    case 'string': return 'std::string';
    case 'ListNode': return 'ListNode*';
    default: return type.endsWith('[]') ? 'std::vector<' + cppWireType(type.slice(0, -2) as WireType) + '>' : type;
  }
}
