package app.omnix.viewer;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.WebView;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The user chooses the destination. The bundled page exposes only one bounded PDF buffer. */
final class PdfExport {
    static final int SAVE = 45;
    private static final Pattern ROUTE = Pattern.compile("https://appassets\\.androidplatform\\.net/_omnix/export/([0-9a-f-]{36})/([1-9][0-9]{0,8})");
    private final Activity activity;
    private final WebView viewer;
    private String pending;
    private int size;
    private volatile boolean closed;
    PdfExport(Activity activity, WebView viewer) {this.activity=activity;this.viewer=viewer;}
    boolean open(Uri uri) {
        Matcher match=ROUTE.matcher(uri.toString());
        if(!match.matches()) return false;
        if(pending!=null) return true;
        int length=Integer.parseInt(match.group(2));
        if(length>64*1024*1024) {message("Export limit is 64 MiB.");return true;}
        pending=match.group(1);size=length;
        try {activity.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/pdf").putExtra(Intent.EXTRA_TITLE,"Omnix export.pdf"),SAVE);}
        catch(RuntimeException e){pending=null;message("No save picker available.");}
        return true;
    }
    void finish(int result, Intent data) {
        final String token=pending;final int length=size;
        if(token==null) return;
        final Uri dest=data==null?null:data.getData();
        if(result!=Activity.RESULT_OK || dest==null || !"content".equals(dest.getScheme())) {pending=null;return;}
        new Thread(()->{
            try(OutputStream output=activity.getContentResolver().openOutputStream(dest,"wt")) {
                if(output==null) throw new IOException();
                for(int pos=0;pos<length;pos+=32768){
                    if(closed) throw new IOException();
                    final int start=pos;
                    ArrayBlockingQueue<String> answer=new ArrayBlockingQueue<>(1);
                    activity.runOnUiThread(()->{
                        if(closed || !"https://appassets.androidplatform.net/index.html".equals(viewer.getUrl())) {answer.offer("");return;}
                        viewer.evaluateJavascript("window.omnixExportChunk?.('"+token+"',"+start+")",v->answer.offer(v==null?"":v));
                    });
                    String value=answer.poll(12,TimeUnit.SECONDS);
                    if(value==null || value.length()<3 || value.charAt(0)!='\"' || value.charAt(value.length()-1)!='\"')throw new IOException();
                    byte[] chunk=Base64.decode(value.substring(1,value.length()-1),Base64.NO_WRAP);
                    if(chunk.length!=Math.min(32768,length-pos)) throw new IOException();
                    output.write(chunk);
                }
            }catch(Exception error){activity.runOnUiThread(()->{pending=null;message("Export interrupted. Please save again.");});return;}
            activity.runOnUiThread(()->{pending=null;if(!closed)viewer.evaluateJavascript("window.dispatchEvent(new CustomEvent('omnix-export-saved',{detail:'"+token+"'}))",null);message("PDF saved");});
        },"omnix-pdf-export").start();
    }
    void close(){closed=true;}
    private void message(String text){if(!closed)Toast.makeText(activity,text,Toast.LENGTH_LONG).show();}
}
