import { describe, expect, it } from "vitest";
import { buildPreviewDocument, extractCodeFiles, previewEntries } from "./preview";

const fence = "```";

describe("archivos de las respuestas", () => {
  it("toma el nombre de la apertura, de la línea anterior o del lenguaje", () => {
    const files = extractCodeFiles([
      `Aquí tienes:\n\n${fence}html\n<h1>Hola</h1>\n${fence}\n\n**styles.css**\n${fence}css\nh1{color:red}\n${fence}\n\n${fence}js app.js\nconsole.log(1)\n${fence}`,
    ]);
    expect(files.map((f) => f.path)).toEqual(["app.js", "index.html", "styles.css"]);
    expect(files.find((f) => f.path === "index.html")?.content).toBe("<h1>Hola</h1>");
  });

  it("la versión posterior de un archivo sustituye a la anterior", () => {
    const files = extractCodeFiles([`${fence}html index.html\nv1\n${fence}`, `Revisado:\n${fence}html index.html\nv2\n${fence}`]);
    expect(files).toEqual([{ path: "index.html", content: "v2" }]);
  });

  it("ignora bloques sin lenguaje ni nombre (salidas de terminal) y rutas peligrosas", () => {
    const files = extractCodeFiles([`${fence}\n$ ls\n${fence}\n${fence}html ../../etc/x.html\n<p>x</p>\n${fence}`]);
    expect(files.map((f) => f.path)).toEqual(["index.html"]);
  });

  it("un documento HTML completo sin nombre es la nueva versión de index.html (p. ej. el revisor)", () => {
    const files = extractCodeFiles([
      `**index.html**\n${fence}html\n<!DOCTYPE html>\n<html><body>v1</body></html>\n${fence}`,
      `Versión corregida:\n${fence}html\n<!DOCTYPE html>\n<html><body>v2</body></html>\n${fence}\n\nY un detalle:\n${fence}html\n<button>Comprar</button>\n${fence}`,
    ]);
    expect(files.find((f) => f.path === "index.html")?.content).toContain("v2");
    expect(files.map((f) => f.path)).toEqual(["fragmento-1.html", "index.html"]);
  });

  it("dos bloques del mismo lenguaje sin nombre no se pisan", () => {
    const files = extractCodeFiles([`${fence}css\na{}\n${fence}\n${fence}css\nb{}\n${fence}`]);
    expect(files.map((f) => f.path)).toEqual(["fragmento-1.css", "styles.css"]);
  });
});

describe("vista previa", () => {
  const files = [
    { path: "about.html", content: "<p>about</p>" },
    { path: "index.html", content: '<link rel="stylesheet" href="css/a.css"><script src="./app.js"></script><script src="https://cdn.x/y.js"></script>' },
    { path: "css/a.css", content: "body{color:blue}</style>" },
    { path: "app.js", content: 'alert("</script>")' },
  ];

  it("index.html es la primera página", () => {
    expect(previewEntries(files)).toEqual(["index.html", "about.html"]);
  });

  it("incrusta CSS y JS locales, deja los externos y no rompe las etiquetas", () => {
    const doc = buildPreviewDocument(files, "index.html")!;
    expect(doc).toContain('<style data-from="css/a.css">');
    expect(doc).toContain("body{color:blue}<\\/style>");
    expect(doc).toContain('<script data-from="app.js">');
    expect(doc).toContain('alert("<\\/script>")');
    expect(doc).toContain('src="https://cdn.x/y.js"');
    expect(buildPreviewDocument(files, "nope.html")).toBeNull();
  });
});
