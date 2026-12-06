// paroxysm launcher for google apps script; deploy as web app (execute as me, access anyone)
function doGet() {
  return HtmlService.createHtmlOutputFromFile("index")
    .setTitle("paroxysm")
    .setFaviconUrl("https://cdn.jsdelivr.net/gh/lynverix/paroxysm@main/assets/paroxysm/paroxysm_darkmode_icon.png")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}
