package app.omnix.viewer;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** Only app-created scan files in private cache; grants never expose filesystem paths. */
public final class ScanProvider extends ContentProvider {
    @Override public boolean onCreate(){return true;}
    private File file(Uri uri){
        String path=uri.getPath();
        if(path==null || !path.matches("/[a-f0-9-]{36}\\.jpg")) throw new IllegalArgumentException("Unknown scan");
        File file=new File(new File(getContext().getCacheDir(),"scans"),path.substring(1));
        if(!file.isFile())throw new IllegalArgumentException("Scan no longer available");
        return file;
    }
    @Override public String getType(Uri uri){file(uri);return "image/jpeg";}
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException {
        int flags;
        switch(mode){case "r":flags=ParcelFileDescriptor.MODE_READ_ONLY;break;case "w":case "wt":flags=ParcelFileDescriptor.MODE_WRITE_ONLY|ParcelFileDescriptor.MODE_TRUNCATE;break;case "rw":case "rwt":flags=ParcelFileDescriptor.MODE_READ_WRITE | (mode.equals("rwt") ? ParcelFileDescriptor.MODE_TRUNCATE : 0);break;default:throw new FileNotFoundException("Invalid mode");}
        return ParcelFileDescriptor.open(file(uri),flags);
    }
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String order){
        File file=file(uri);String[] cols=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;
        MatrixCursor cursor=new MatrixCursor(cols,1);MatrixCursor.RowBuilder row=cursor.newRow();
        for(String col:cols)row.add(OpenableColumns.DISPLAY_NAME.equals(col)?"Scan-"+file.getName().substring(0,8)+".jpg":OpenableColumns.SIZE.equals(col)?file.length():null);return cursor;
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
    @Override public int update(Uri uri,ContentValues values,String sel,String[] args){throw new UnsupportedOperationException();}
    @Override public int delete(Uri uri,String sel,String[] args){throw new UnsupportedOperationException();}
}
