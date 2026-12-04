const dynamicNamespace = 'http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray';
export const arrayMetadataPath = 'xl/metadata.xml';
export const arrayMetadataType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml';

const byName = (root: Element, name: string) => Array.from(root.children).filter(el => el.localName === name);

export function dynamicMetadataIndexes(root: Element) {
  const types = byName(root, 'metadataTypes')[0];
  const list = byName(root, 'cellMetadata')[0];
  const future = byName(root, 'futureMetadata').find(el => el.getAttribute('name') === 'XLDAPR');
  if (!types || !list || !future) return new Set<number>();
  const next = byName(types, 'metadataType').findIndex(el => el.getAttribute('name') === 'XLDAPR') + 1;
  if (!next) return new Set<number>();
  const blocks = byName(future, 'bk');
  const indexes = new Set<number>();
  byName(list, 'bk').forEach((bk, index) => {
    if (byName(bk, 'rc').some(rc => {
      if (Number(rc.getAttribute('t')) !== next) return false;
      const properties = blocks[Number(rc.getAttribute('v'))]?.getElementsByTagNameNS(dynamicNamespace, 'dynamicArrayProperties')[0];
      return !!properties && ['1', 'true'].includes(properties.getAttribute('fDynamic') || '');
    })) indexes.add(index + 1);
  });
  return indexes;
}

export function dynamicArrayMetadata(mainNamespace: string) {
  return `<metadata xmlns="${mainNamespace}" xmlns:xda="${dynamicNamespace}"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>`;
}
