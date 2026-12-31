package app.omnix.viewer;

import android.app.Activity;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import android.webkit.WebView;
import android.widget.Toast;
import org.json.JSONTokener;
import java.util.Locale;

/** Speak only after a gesture and only with an installed, non-network voice. */
final class LocalSpeech {
    private final Activity activity;
    private TextToSpeech engine;
    private int generation;
    LocalSpeech(Activity activity) { this.activity=activity; }
    void stop() { generation++; if(engine!=null){engine.stop();engine.shutdown();engine=null;} }
    void read(WebView viewer) {
        stop(); final int request=generation;
        viewer.evaluateJavascript("(()=>{const v=document.querySelector('.viewer:not([hidden]) .mount');const p=v?.querySelector('[data-current] > div')||v?.firstElementChild;return (window.getSelection()?.toString()||(p?.shadowRoot||p)?.textContent||'').trim().slice(0,16000)})()", value -> {
            if(request!=generation) return;
            String text;
            try {Object decoded=new JSONTokener(value).nextValue();text=decoded instanceof String?(String)decoded:"";} catch(Exception e){text="";}
            if(text.isEmpty()){message("No readable text on this page.");return;}
            final String content=text;
            engine=new TextToSpeech(activity,status -> activity.runOnUiThread(() -> {
                if(request!=generation || engine==null) return;
                if(status!=TextToSpeech.SUCCESS){message("No device speech engine available.");stop();return;}
                Voice chosen=null;
                if(engine.getVoices()!=null) for(Voice v:engine.getVoices()) {
                    if(v.isNetworkConnectionRequired() || (v.getFeatures()!=null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED))) continue;
                    if(chosen==null || v.getLocale().getLanguage().equals(Locale.getDefault().getLanguage())) chosen=v;
                    if(v.getLocale().equals(Locale.getDefault())) break;
                }
                if(chosen==null || engine.setVoice(chosen)!=TextToSpeech.SUCCESS){message("Install an offline voice in Android speech settings.");stop();return;}
                int limit=TextToSpeech.getMaxSpeechInputLength();
                for(int start=0;start<content.length();){int end=Math.min(content.length(),start+limit);if(end<content.length() && Character.isHighSurrogate(content.charAt(end-1))) end--;
                    if(engine.speak(content.substring(start,end),TextToSpeech.QUEUE_ADD,null,"omnix-"+start)==TextToSpeech.ERROR){message("Could not read this page aloud.");stop();return;}start=end;}
            }));
        });
    }
    private void message(String message){Toast.makeText(activity,message,Toast.LENGTH_SHORT).show();}
}
