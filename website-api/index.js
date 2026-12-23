const { app } = require("@azure/functions");
const { sharePage } = require("./page.js");

// landing/staticwebapp.config.json sends /l/<token> here. Azure puts the
// address that was asked for into this header; a visitor can't set it.
app.http("share", {
  route: "share",
  methods: ["GET", "HEAD"],
  authLevel: "anonymous",
  handler: async (request) => {
    const page = await sharePage(request.headers.get("x-ms-original-url"));
    return request.method === "HEAD" ? { ...page, body: undefined } : page;
  },
});
