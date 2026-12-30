import type { DiskDoor } from '../../core/doors/disk.js';
import { folderFiles } from './folder-files.js';
import { createFile, makeFolder, writeOver } from './new-file.js';
import { onceReader } from './once-reader.js';
import * as place from './places.js';
import { fileNow, readWhole, startsBinary } from './read-file.js';
import { writeCopy } from './rule-copy.js';
import type { Folders } from './rule-copy.js';
import { readSettings } from './settings-files.js';

export function diskDoor(folders: Folders): DiskDoor {
  return {
    folderFiles,
    realPath: place.realPath,
    mayBeThere: place.mayBeThere,
    isThere: place.isThere,
    isSeen: place.isSeen,
    isFolder: place.isFolder,
    isLink: place.isLink,
    kindAt: place.kindAt,
    standingAt: place.standingAt,
    identityOf: place.identityOf,
    isReadThroughLink: place.isReadThroughLink,
    startsBinary,
    readWhole,
    fileNow,
    onceReader,
    readSettings,
    makeFolder,
    createFile,
    isRunnable: place.isRunnable,
    writeOver,
    barrierTo: place.barrierTo,
    writeCopy: (root, files) => writeCopy(root, folders, files),
  };
}
