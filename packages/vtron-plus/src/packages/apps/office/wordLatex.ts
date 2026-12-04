import { Document as DocxDocument, type IContext } from 'docx';
import { Math as DocxMath, latexToMath } from 'docx/math';
import { wordEquationLimit, wordMathNamespace } from './wordMath';

const namespaces: Record<string, string> = {
  m: wordMathNamespace,
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  xml: 'http://www.w3.org/XML/1998/namespace',
};
let file: DocxDocument | undefined;

function namespace(name: string) {
  const prefix = name.split(':', 1)[0];
  if (!Object.hasOwn(namespaces, prefix)) throw new Error('不支持的公式节点');
  return namespaces[prefix];
}

/** Serialize the math components prepared by docx without building another document package. */
export function parseWordLatex(input: string) {
  const text = input.trim()
    .replace(/^\$\$([\s\S]*)\$\$$|^\$([^$]*)\$$|^\\\[([\s\S]*)\\\]$|^\\\(([\s\S]*)\\\)$/u,
      (_whole, a, b, c, d) => a ?? b ?? c ?? d)
    .trim();
  if (!text || text.length > wordEquationLimit) throw new Error('请输入有效的公式');
  const components = latexToMath(text);
  if (!components.length) throw new Error('公式中没有可显示的内容');
  file ??= new DocxDocument({ sections: [] });
  const context: IContext = { file, viewWrapper: file.Document, stack: [] };
  const prepared = new DocxMath({ children: components }).prepForXml(context)?.['m:oMath'];
  if (!prepared) throw new Error('公式解析结果为空');
  const doc = document.implementation.createDocument(wordMathNamespace, 'm:oMath');
  function append(parent: Element, value: unknown) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
      parent.append(doc.createTextNode(String(value)));
    else if (Array.isArray(value)) {
      for (const item of value) append(parent, item);
    } else if (value && typeof value === 'object') {
      for (const [key, part] of Object.entries(value)) {
        if (key === '_attr') {
          for (const [attr, value] of Object.entries(part as Record<string, unknown>))
            parent.setAttributeNS(namespace(attr), attr, String(value));
        } else {
          const element = doc.createElementNS(namespace(key), key);
          append(element, part);
          parent.append(element);
        }
      }
    }
  }
  append(doc.documentElement, prepared);
  return doc.documentElement;
}
