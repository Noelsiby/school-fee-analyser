/**
 * One student app, one build per school.
 *
 *   SCHOOL=sunrise npx eas build -p android --profile production
 *
 * Each school has a folder  schools/<id>/  with a school.json (its name, app id, server address,
 * Expo project, Firebase file) and, if it has its own, its pictures: icon.png, splash-icon.png,
 * android-icon-foreground.png, android-icon-monochrome.png, favicon.png, google-services.json.
 * Matha uses the shared pictures in assets/. Any other school must have its own pictures, because
 * its app must never ship with another school's icon or push-notification file. With no SCHOOL set,
 * the app is Matha's.
 * app.json holds the settings every school shares.
 */
const fs = require('fs');
const path = require('path');

const id = (process.env.SCHOOL || 'matha').toLowerCase();
const dir = path.join(__dirname, 'schools', id);
if (!fs.existsSync(path.join(dir, 'school.json'))) throw new Error(`No school "${id}": create mobile/schools/${id}/school.json first (see docs/NEW-SCHOOL-SETUP.md).`);
const school = JSON.parse(fs.readFileSync(path.join(dir, 'school.json'), 'utf8'));

const isMatha = id === 'matha';
const has = (file) => fs.existsSync(path.join(dir, file));
// A school's own file if it has one; only Matha may use the shared files in assets/
const own = (file, fallback) => (has(file) ? `./schools/${id}/${file}` : isMatha ? fallback : undefined);
const missing = ['icon.png', 'splash-icon.png', 'android-icon-foreground.png', 'favicon.png'].filter((f) => !has(f));
if (!isMatha && missing.length) throw new Error(`schools/${id} is missing ${missing.join(', ')}. Add the school's own pictures first (see the checklist printed by scripts/new-school.js).`);

module.exports = ({ config }) => {
  const e = { ...config };
  e.name = school.name;
  e.slug = school.slug;
  e.scheme = school.scheme;
  e.icon = own('icon.png', './assets/icon.png');
  e.ios = { ...e.ios, bundleIdentifier: school.iosBundleId || school.androidPackage };
  e.android = {
    ...e.android,
    package: school.androidPackage,
    adaptiveIcon: {
      ...e.android?.adaptiveIcon,
      foregroundImage: own('android-icon-foreground.png', './assets/android-icon-foreground.png'),
      monochromeImage: own('android-icon-monochrome.png', './assets/android-icon-monochrome.png'),
    },
    googleServicesFile: own('google-services.json', './google-services.json'), // none = the app builds, but push notifications are off
  };
  if (!e.android.adaptiveIcon.monochromeImage) delete e.android.adaptiveIcon.monochromeImage;
  if (!e.android.googleServicesFile) delete e.android.googleServicesFile;
  e.web = { ...e.web, favicon: own('favicon.png', './assets/favicon.png') };
  e.plugins = (e.plugins || []).map((p) => (Array.isArray(p) && p[0] === 'expo-splash-screen'
    ? [p[0], { ...p[1], image: own('splash-icon.png', './assets/splash-icon.png') }] : p));
  if (school.easOwner) e.owner = school.easOwner; else if (!isMatha) delete e.owner;
  e.extra = { ...e.extra, eas: { projectId: school.easProjectId }, apiUrl: school.apiUrl, chooseSchool: !!school.chooseSchool, school: school.fallback || { name: school.name, shortName: school.name } };
  e.updates = { ...e.updates, url: `https://u.expo.dev/${school.easProjectId}` };
  return e;
};
