import { check } from "ferrolink";
for (const version of ["old","candidate","fixed"]) {
  const report = await check({root:"example/"+version});
  console.log(JSON.stringify({fixture:version, issues:report.issues}));
}
