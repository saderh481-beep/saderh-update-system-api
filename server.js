const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { parse } = require('semver');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true })); // To parse URL-encoded bodies

// Directories
const APKS_DIR = path.join(__dirname, 'apks');
const VERSIONS_FILE = path.join(__dirname, 'versions.json');

// Ensure apks directory exists
if (!fs.existsSync(APKS_DIR)) {
  fs.mkdirSync(APKS_DIR, { recursive: true });
}

// Multer storage configuration
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, APKS_DIR);
  },
  filename: function (req, file, cb) {
    // We will ignore the original filename and set it based on the version from the form data
    // However, multer needs a filename to store the file temporarily. We'll set it to the originalname for now and then rename.
    cb(null, file.originalname);
  }
});

const upload = multer({ storage: storage });

// Helper to read versions file
function getVersions() {
  try {
    if (fs.existsSync(VERSIONS_FILE)) {
      const data = fs.readFileSync(VERSIONS_FILE, 'utf8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.error('Error reading versions file:', error);
  }
  return []; // Return empty array if file doesn't exist or error
}

// Helper to write versions file
function setVersions(versions) {
  try {
    // Sort versions by semver descending (latest first)
    versions.sort((a, b) => {
      return parse(b.version).compare(parse(a.version));
    });
    fs.writeFileSync(VERSIONS_FILE, JSON.stringify(versions, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.error('Error writing versions file:', error);
    return false;
  }
}

// Route to check for updates (returns the latest version)
app.get('/api/update/check', (req, res) => {
  const versions = getVersions();
  if (versions.length === 0) {
    return res.status(404).json({ error: 'No versions available' });
  }
  // The versions are already sorted descending by setVersions, so the first is the latest
  const latest = versions[0];
  const downloadUrl = `${req.protocol}://${req.get('host')}/api/download/${latest.version}`;
  res.json({
    version: latest.version,
    releaseNotes: latest.releaseNotes || '',
    mandatory: latest.mandatory || false,
    downloadUrl: downloadUrl
  });
});

// Route to download APK by version
app.get('/api/download/:version', (req, res) => {
  const version = req.params.version;
  const fileName = `sader_mobil-v${version}.apk`;
  const filePath = path.join(APKS_DIR, fileName);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'APK not found for version ' + version });
  }

  res.download(filePath, fileName, (err) => {
    if (err) {
      console.error('Error sending file:', err);
      res.status(500).json({ error: 'Failed to download APK' });
    }
  });
});

// Route to upload a new APK
app.post('/api/upload', upload.single('apk'), (req, res) => {
  try {
    const { version, releaseNotes, mandatory } = req.body;
    if (!version) {
      return res.status(400).json({ error: 'Version is required' });
    }

    // Validate version format (semver)
    if (!parse(version)) {
      return res.status(400).json({ error: 'Invalid version format. Use semver (e.g., 1.0.0)' });
    }

    // Check if file was uploaded
    if (!req.file) {
      return res.status(400).json({ error: 'No APK file uploaded' });
    }

    // Define the new file name
    const newFileName = `sader_mobil-v${version}.apk`;
    const oldFilePath = path.join(APKS_DIR, req.file.filename);
    const newFilePath = path.join(APKS_DIR, newFileName);

    // Rename the file
    fs.renameSync(oldFilePath, newFilePath);

    // Prepare version info
    const versionInfo = {
      version: version,
      releaseNotes: releaseNotes || '',
      mandatory: mandatory === 'true' || mandatory === true,
      uploadedAt: new Date().toISOString()
    };

    // Read existing versions, add the new one, and save
    let versions = getVersions();
    // Remove any existing entry for this version (to avoid duplicates)
    versions = versions.filter(v => v.version !== version);
    versions.push(versionInfo);
    if (setVersions(versions)) {
      res.json({ 
        message: 'APK uploaded successfully', 
        version: version,
        fileName: newFileName 
      });
    } else {
      // Try to revert the file rename? For now, just error.
      res.status(500).json({ error: 'Failed to save version information' });
    }
  } catch (error) {
    console.error('Error in upload:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Route to get all versions (for admin)
app.get('/api/versions', (req, res) => {
  const versions = getVersions();
  res.json(versions);
});

// Serve static files from apks directory (optional, for direct access)
app.use('/apks', express.static(APKS_DIR));

// Health check
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
  console.log(`Update API server running on port ${PORT}`);
  console.log(`APKs directory: ${APKS_DIR}`);
  console.log(`Versions file: ${VERSIONS_FILE}`);
});
