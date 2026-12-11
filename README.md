# Maddie's Portfolio

A vanilla JavaScript portfolio hosted as a static site. `index.html` is the public portfolio; `login.html` is the sign-in page and authenticated CMS. Firebase Realtime Database stores categories and project details, and Firebase Storage stores project images.

## Firebase setup

1. Create a Firebase project and register a **Web app**.
2. In **Authentication → Sign-in method**, enable **Email/Password**. Create accounts for yourself and any editors in **Authentication → Users**. The site has no sign-up form.
3. In **Build → Realtime Database**, create a database. Copy the URL shown on the Realtime Database page; Firebase assigns a URL based on the database's region.
4. Create a **Storage** bucket. Copy the web app settings into `js/firebase-config.js`, including the Realtime Database URL as `databaseURL`. The Firebase web config is visible in a static site, so use Firebase security rules to protect writes; never put service-account keys in this project.
5. Publish the rules below and deploy this folder to GitHub Pages. Add the GitHub Pages host (for example, `yourname.github.io`) to Firebase Auth's authorized domains.

### Realtime Database rules

```json
{
  "rules": {
    ".read": false,
    ".write": false,
    "categories": {
      ".read": true,
      ".write": "auth != null"
    },
    "projects": {
      ".read": true,
      ".write": "auth != null"
    }
  }
}
```

Public reads let anyone view the portfolio. Writes require a signed-in Firebase account.

### Storage rules

```text
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /portfolio/{projectId}/{fileName} {
      allow read: if true;
      allow write: if request.auth != null
        && (request.resource == null
          || (request.resource.size <= 10 * 1024 * 1024
            && request.resource.contentType.matches('image/.*')));
    }
  }
}
```

## Data structure

Categories are stored at `categories/{categoryId}` with a `name`. The first-use shortcut creates `digital_design` and `paintings` starter categories. Projects are stored at `projects/{projectId}` with `name`, `date` (`YYYY-MM-DD`), `categoryId`, `imageUrl`, `storagePath`, `createdAt`, and `updatedAt`. Images are uploaded under `portfolio/{projectId}/`.

`index.html` and `login.html` stay at the project root for GitHub Pages. Public portfolio styles are in `css/portfolio.css`, CMS styles are in `css/styles.css`, and JavaScript modules are in `js/`.

`index.html` reads portfolio data publicly and displays projects by category. `login.html` contains the sign-in and management dashboard; it does not offer account creation. Start with `index.html` from a local web server or GitHub Pages. Opening HTML files directly may block ES module imports in the browser.
