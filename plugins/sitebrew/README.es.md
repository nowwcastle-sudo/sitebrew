# Sitebrew

Una conversación breve basta para crear tres propuestas de sitio web y compararlas en Studio desde el navegador local. Los complementos de Claude Code y Codex inician una versión fija del servidor MCP de Sitebrew. Elige una carpeta local y usa Node.js 22.12 o posterior. Puedes trabajar sin clonar el repositorio.

Usa **new** para crear propuestas, **revise** para aplicar las notas de Studio o restaurar una revisión, y **deliver** para generar el código Next.js. Antes de desplegar, confirma el destino, la visibilidad y el hash del artefacto. La salida de servidor requiere Node.js 24.13 o posterior.

Para iniciar MCP directamente:

```sh
npx -y sitebrew@2.0.0 mcp
```
