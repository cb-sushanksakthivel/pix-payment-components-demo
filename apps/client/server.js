import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.resolve(__dirname, "../..");
const app = express();
const PORT = 8081;

app.use(express.static(__dirname));
app.use("/shared", express.static(path.join(demoRoot, "shared")));
app.use("/docs", express.static(path.join(demoRoot, "docs")));
app.get("/README.md", (_req, res) => {
  res.type("text/markdown").sendFile(path.join(demoRoot, "README.md"));
});

app.listen(PORT, () => {
  console.log(`Checkout page running at http://localhost:${PORT}/`);
});
