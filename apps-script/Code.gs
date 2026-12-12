// paroxysm launcher for google apps script; deploy as web app (execute as me, access anyone)
// add ?tab=<name> to the /exec link to open disguised; google only lets the title and icon be set here, once per load
const DISGUISES = {
  docs: ["Untitled document - Google Docs", "https://ssl.gstatic.com/docs/documents/images/kix-favicon-2023q4.ico"],
  classroom: ["Home - Classroom", "https://ssl.gstatic.com/classroom/favicon.png"],
  drive: ["My Drive - Google Drive", "https://ssl.gstatic.com/images/branding/product/1x/drive_2020q4_32dp.png"],
  canvas: ["Dashboard", "https://canvas.instructure.com/favicon.ico"],
  khan: ["Khan Academy | Free Online Courses", "https://www.khanacademy.org/favicon.ico"],
  wikipedia: ["Wikipedia, the free encyclopedia", "https://en.wikipedia.org/static/favicon/wikipedia.ico"],
  notion: ["Notion \u2013 The all-in-one workspace", "https://www.notion.so/images/favicon.ico"],
  github: ["GitHub", "https://github.com/favicon.ico"]
};

function doGet(e) {
  const [title, icon] = DISGUISES[e && e.parameter.tab] || ["paroxysm", "https://cdn.jsdelivr.net/gh/lynverix/paroxysm@main/assets/paroxysm/paroxysm_darkmode_icon.png"];
  const page = HtmlService.createHtmlOutputFromFile("index")
    .setTitle(title)
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
  // a rejected icon must not break the page
  try { page.setFaviconUrl(icon); } catch (err) {}
  return page;
}
