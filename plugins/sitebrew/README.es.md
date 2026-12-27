# Sitebrew

Una conversación breve basta para crear tres propuestas de sitio web y compararlas en Studio desde el navegador local. Los complementos de Claude Code y Codex inician una versión fija del servidor MCP de Sitebrew. Elige una carpeta local y usa Node.js 22.12 o posterior. Puedes trabajar sin clonar el repositorio.

Usa **new** para crear propuestas, **revise** para aplicar las notas de Studio o restaurar una revisión, y **deliver** para generar el código Next.js. Antes de desplegar, confirma el destino, la visibilidad y el hash del artefacto. La salida de servidor requiere Node.js 24.13 o posterior.

El complemento prepara cada versión una vez con npm y la ejecuta con Node. Cada aplicación gestiona su propio proceso. Al desactivar el complemento se evitan nuevos inicios. Para iniciar MCP manualmente, usa este comando.

```sh
npx -y sitebrew@2.0.1 mcp
```
