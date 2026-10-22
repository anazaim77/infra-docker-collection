-- Staging schemas for the legacy CSV import (cms M4.1). Run once, on first init of the data volume.
CREATE DATABASE IF NOT EXISTS legacy_drt CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS legacy_mtm CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL ON legacy_drt.* TO 'cms'@'%';
GRANT ALL ON legacy_mtm.* TO 'cms'@'%';
