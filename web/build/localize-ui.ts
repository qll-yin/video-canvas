import ts from "typescript";

/** 只处理前台展示文字。保留事件、业务参数、表单值、用户内容及生成提示词。 */
const displayKeys = new Set([
  "title",
  "label",
  "aria-label",
  "aria-description",
  "description",
  "message",
  "placeholder",
  "tooltip",
  "hint",
  "emptyText",
  "emptyTitle",
  "confirmText",
  "cancelText",
  "alt",
  "errorText",
  "loadingText",
  "okText",
  "submitText",
  "subtitle",
  "helperText",
  "buttonText",
  "emptyDescription",
  "confirmLabel",
  "cancelLabel",
  "caption",
  "emptyHint",
  "emptyMessage",
  "ariaLabel",
  "textLabel",
  "actionLabel",
  "fallbackLabel",
  "helper",
  "unitLabel",
  "tabLabel",
  "shortLabel",
  "tooltipText",
  "emptyLabel",
  "buttonLabel",
  "confirmTitle",
  "confirmDescription",
  "searchPlaceholder",
  "loadingLabel",
  "errorMessage",
  "successMessage",
]);

// 这些模块只返回用户可见的提示/校验结果。其他工具函数的返回值可能用于业务判断。
const messageModules =
  /\/utils\/(?:auth\/register-rules|profile\/(?:profile-rules|ledger|password-form)|payment\/return|drama\/(?:jobs|episodes)|tasks\/capabilities)\.ts$/;
const labelMap =
  /(?:_LABELS?|_TEXTS?|_TITLES?|_MESSAGES?|_HINTS?|_DESCRIPTIONS?|_TOOLTIPS?|_NAMES?|_CAPTIONS?|_STATUS|^CLI_FEATURE_GROUPS|^REF_WORD)$/;
function inLabels(node: ts.Node) {
  let item = node.parent;
  while (
    item &&
    (ts.isObjectLiteralExpression(item) ||
      ts.isPropertyAssignment(item) ||
      ts.isArrayLiteralExpression(item) ||
      ts.isAsExpression(item) ||
      ts.isSatisfiesExpression(item))
  )
    item = item.parent;
  return !!item && ts.isVariableDeclaration(item) && labelMap.test(item.name.getText());
}
function display(node: ts.Node): boolean {
  const p = node.parent;
  if (!p) return false;
  if (ts.isReturnStatement(p)) return messageModules.test(node.getSourceFile().fileName);
  if (ts.isVariableDeclaration(p) && p.initializer === node)
    return /^(?:label|tooltip|hint|placeholder|ariaLabel|buttonText|emptyText|statusText|errorText|submitLabel|titleText|actionLabel|helperText)$/.test(
      p.name.getText(),
    );
  if (ts.isArrayLiteralExpression(p)) return inLabels(node);
  if (ts.isJsxExpression(p))
    return !ts.isJsxAttribute(p.parent) || displayKeys.has(p.parent.name.getText());
  if (ts.isJsxAttribute(p)) return displayKeys.has(p.name.getText());
  if (ts.isPropertyAssignment(p) && p.initializer === node) {
    const name = p.name.getText();
    if (["value", "text", "prompt", "id", "key", "type", "input", "content"].includes(name))
      return false;
    if (name === "detail" && node.getSourceFile().fileName.endsWith("/utils/payment/return.ts"))
      return true;
    return displayKeys.has(name) || inLabels(node);
  }
  if (ts.isConditionalExpression(p)) return p.condition !== node && display(p);
  if (ts.isParenthesizedExpression(p)) return display(p);
  if (
    ts.isBinaryExpression(p) &&
    node === p.right &&
    [
      ts.SyntaxKind.QuestionQuestionToken,
      ts.SyntaxKind.BarBarToken,
      ts.SyntaxKind.AmpersandAmpersandToken,
    ].includes(p.operatorToken.kind)
  )
    return display(p);
  if (ts.isCallExpression(p) && p.arguments[0] === node)
    return /^(?:toast(?:\.(?:success|error|warning|info|message|loading))?|alert|confirm|setError|setLoginError|setNotice|setMessage|blocked)$/.test(
      p.expression.getText(),
    );
  return false;
}

/** 在 JSX 编译前标注静态文案。切换语言时重新加载，使模块顶层定义的选项也使用新语言。 */
export function localizeUI(code: string, id: string, collect?: (text: string) => void) {
  const path = id.replaceAll("\\", "/").split("?")[0]!;
  if (
    !/\/src\/(?:components|hooks|pages|utils|store|constants)\/.*\.tsx?$/.test(path) ||
    /\/admin\/|\/admin-ui\/|\.d\.ts$/.test(path) ||
    !/[\p{Script=Han}]/u.test(code)
  )
    return;
  const source = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true);
  const edits: { start: number; end: number; text: string }[] = [];
  function visit(node: ts.Node) {
    // 动态文案按原顺序传值，翻译时可移动占位符，表达式及求值次数不变。
    if (ts.isTemplateExpression(node) && display(node)) {
      const text =
        node.head.text + node.templateSpans.map((s, i) => "{" + i + "}" + s.literal.text).join("");
      if (/\p{Script=Han}/u.test(text)) {
        collect?.(text.trim());
        const values = node.templateSpans.map((s) => "(" + s.expression.getText() + ")");
        edits.push({
          start: node.getStart(),
          end: node.end,
          text: "__siteFormat(" + JSON.stringify(text) + "," + values.join(",") + ")",
        });
        return;
      }
    }
    const jsx = ts.isJsxText(node);
    if (
      jsx ||
      ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && display(node))
    ) {
      const literal = jsx ? node.text.replace(/[ \t]*\r?\n[ \t]*/g, " ").trim() : node.text;
      const value = jsx
        ? (/^\s+/.test(node.text) && !/^\s*\n/.test(node.text) ? " " : "") +
          literal +
          (/\s+$/.test(node.text) && !/\n\s*$/.test(node.text) ? " " : "")
        : literal;
      const text = value.trim();
      if (!/\p{Script=Han}/u.test(text) || (text.includes("&") && jsx)) return;
      collect?.(text);
      const call = "__siteText(" + JSON.stringify(value) + ")";
      const wrapped = jsx || ts.isJsxAttribute(node.parent);
      edits.push({
        start: jsx ? node.getFullStart() : node.getStart(),
        end: node.end,
        text: wrapped ? "{" + call + "}" : call,
      });
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!edits.length) return;
  let result = 'import { uiText as __siteText, uiFormat as __siteFormat } from "@/i18n/ui";\n';
  let last = 0;
  for (const edit of edits) {
    result += code.slice(last, edit.start) + edit.text;
    last = edit.end;
  }
  return result + code.slice(last);
}
