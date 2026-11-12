// Kleiner Baustein zum Erzeugen von Elementen.
// Text wird immer als textContent gesetzt, nie als HTML – die Daten stammen von fremden Webseiten.

export function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}
