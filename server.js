const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// Directories
const APKS_DIR = path.join(__dirname, 'apks');
const VERSION_FILE = path.join(__dirname, 'version.json');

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
    // Expecting file name like app-v1.0.0.apk
    cb(null, file.originalname);
  }
});

const upload = multer({ storage: storage });

// Helper to read version file
function getVersionInfo() {
  try {
    if (fs.existsSync(VERSION_FILE)) {
      const data = fs.readFileSync(VERSION_FILE, 'utf8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.error('Error reading version file:', error);
  }
  return null;
}

// Helper to write version file
function setVersionInfo(versionInfo) {
  try {
    fs.writeFileSync(VERSION_FILE, JSON.stringify(versionInfo, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.error('Error writing version file:', error);
    return false;
  }
}

// Route to check for updates
app.get('/api/update/check', (req, res) => {
  const versionInfo = getVersionInfo();
  if (!versionInfo) {
    return res.status(500).json({ error: 'Version information not available' });
  }

  // Construct download URL (assuming the API is hosted at the same domain)
  const downloadUrl = `${req.protocol}://${req.get('host')}/api/download/${versionInfo.version}`;

  res.json({
    version: versionInfo.version,
    releaseNotes: versionInfo.releaseNotes || '',
    mandatory: versionInfo.mandatory || false,
    downloadUrl: downloadUrl
  });
});

// Route to download APK by version
app.get('/api/download/:version', (req, res) => {
  const version = req.params.version;
  const fileName = `app-v${version}.apk`;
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

// Route to upload a new APK and set version info
app.post('/api/upload', upload.single('apk'), (req, res) => {
  try {
    const { version, releaseNotes, mandatory } = req.body;
    if (!version) {
      return res.status(400).json({ error: 'Version is required' });
    }

    // Validate version format (simple check)
    if (!/^\d+\.\d+\.\d+$/.test(version)) {
      return res.status(400).json({ error: 'Invalid version format. Use MAJOR.MINOR.PATCH' });
    }

    // Check if file was uploaded
    if (!req.file) {
      return res.status(400).json({ error: 'No APK file uploaded' });
    }

    // Optionally, you can validate the file extension or MIME type here

    // Prepare version info
    const versionInfo = {
      version: version,
      releaseNotes: releaseNotes || '',
      mandatory: mandatory === 'true' || mandatory === true,
      uploadedAt: new Date().toISOString()
    };

    // Save version info
    if (setVersionInfo(versionInfo)) {
      res.json({ 
        message: 'APK uploaded successfully', 
        version: version,
        fileName: req.file.filename 
      });
    } else {
      res.status(500).json({ error: 'Failed to save version information' });
    }
  } catch (error) {
    console.error('Error in upload:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Route to get current version info (for admin)
app.get('/api/version', (req, res) => {
  const versionInfo = getVersionInfo();
  if (!versionInfo) {
    return res.status(404).json({ error: 'No version information available' });
  }
  res.json(versionInfo);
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
  console.log(`Version file: ${VERSION_FILE}`);
});
