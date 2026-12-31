package app.omnix.viewer;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.pdf.PdfDocument;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.*;
import android.print.pdf.PrintedPdfDocument;
import java.io.FileOutputStream;
import java.io.IOException;

/** Use the original PDF rather than printing the virtualized reader DOM. */
final class PdfPrint extends PrintDocumentAdapter {
    private final Context context;
    private final Uri uri;
    private final String name;
    private PrintAttributes attributes;
    PdfPrint(Context context, Uri uri, String name) { this.context=context; this.uri=uri; this.name=name; }
    @Override public void onLayout(PrintAttributes old, PrintAttributes next, CancellationSignal cancel, LayoutResultCallback result, Bundle extras) {
        attributes=next;
        new Thread(() -> {
            try (ParcelFileDescriptor fd=context.getContentResolver().openFileDescriptor(uri,"r"); PdfRenderer pdf=new PdfRenderer(fd)) {
                if (cancel.isCanceled()) { result.onLayoutCancelled(); return; }
                result.onLayoutFinished(new PrintDocumentInfo.Builder(name).setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).setPageCount(pdf.getPageCount()).build(), !next.equals(old));
            } catch (Exception error) { result.onLayoutFailed("Cannot print this original PDF. Try Print current page instead."); }
        }, "omnix-print-layout").start();
    }
    @Override public void onWrite(PageRange[] ranges, ParcelFileDescriptor destination, CancellationSignal cancel, WriteResultCallback result) {
        final PrintAttributes layout=attributes;
        new Thread(() -> {
            try (ParcelFileDescriptor fd=context.getContentResolver().openFileDescriptor(uri,"r"); PdfRenderer pdf=new PdfRenderer(fd); FileOutputStream stream=new ParcelFileDescriptor.AutoCloseOutputStream(destination)) {
                PrintedPdfDocument out=new PrintedPdfDocument(context,layout);
                try {
                for(int i=0;i<pdf.getPageCount();i++) {
                    if(cancel.isCanceled()) {result.onWriteCancelled();return;}
                    boolean wanted=false;
                    for(PageRange range:ranges) if(range.getStart()<=i && range.getEnd()>=i) {wanted=true;break;}
                    if(!wanted) continue;
                    try(PdfRenderer.Page page=pdf.openPage(i)) {
                        PdfDocument.Page dest=out.startPage(i);
                        try {
                            Rect box=out.getPageContentRect();
                            float scale=Math.min((float)box.width()/page.getWidth(),(float)box.height()/page.getHeight());
                            float w=page.getWidth()*scale,h=page.getHeight()*scale;
                            float density=Math.min(2f,1500f/Math.max(w,h));
                            Bitmap image=Bitmap.createBitmap(Math.max(1,Math.round(w*density)),Math.max(1,Math.round(h*density)),Bitmap.Config.ARGB_8888);
                            try {
                                image.eraseColor(Color.WHITE);page.render(image,null,null,PdfRenderer.Page.RENDER_MODE_FOR_PRINT);
                                float x=box.exactCenterX()-w/2,y=box.exactCenterY()-h/2;
                                dest.getCanvas().drawBitmap(image,null,new RectF(x,y,x+w,y+h),new Paint(Paint.FILTER_BITMAP_FLAG));
                            } finally { image.recycle(); }
                        } finally {out.finishPage(dest);}
                    }
                }
                if(cancel.isCanceled()) {result.onWriteCancelled();return;}
                out.writeTo(stream);
                result.onWriteFinished(ranges);
                } finally {out.close();}
            } catch(Exception error) {if(cancel.isCanceled()) result.onWriteCancelled(); else result.onWriteFailed("Could not print this page range.");}
        }, "omnix-print-pages").start();
    }
}
