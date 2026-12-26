use jni::objects::{JClass, JString};
use jni::sys::jstring;
use jni::JNIEnv;
use moviebox_tui::providers::models::ProviderKind;
use moviebox_tui::service::MovieBoxService;
use std::sync::OnceLock;
use tokio::runtime::Runtime;

fn rt() -> &'static Runtime {
    static RT: OnceLock<Runtime> = OnceLock::new();
    RT.get_or_init(|| Runtime::new().expect("tokio runtime"))
}

fn parse_provider(name: &str) -> ProviderKind {
    match name {
        "4khdhub" => ProviderKind::FourKHdHub,
        "dramachi" => ProviderKind::Dramachi,
        "addons" => ProviderKind::Addons,
        _ => ProviderKind::MovieBox,
    }
}

fn to_jstring(env: &mut JNIEnv, value: String) -> jstring {
    env.new_string(value)
        .expect("couldn't create java string")
        .into_raw()
}

#[no_mangle]
pub extern "system" fn Java_com_pyflix_app_data_MovieBoxBridge_nativeSearch(
    mut env: JNIEnv,
    _class: JClass,
    provider: JString,
    query: JString,
    page: jni::sys::jint,
) -> jstring {
    let provider_s: String = env.get_string(&provider).map(|s| s.into()).unwrap_or_default();
    let query_s: String = env.get_string(&query).map(|s| s.into()).unwrap_or_default();
    let kind = parse_provider(&provider_s);

    let out = rt().block_on(async move {
        let svc = MovieBoxService::new();
        if matches!(kind, ProviderKind::MovieBox) {
            let _ = svc.init_moviebox().await;
        }
        match svc.search_typed(kind, &query_s, page.max(1) as usize).await {
            Ok(items) => serde_json::json!({ "ok": true, "items": items }).to_string(),
            Err(err) => serde_json::json!({ "ok": false, "error": err.to_string() }).to_string(),
        }
    });
    to_jstring(&mut env, out)
}

#[no_mangle]
pub extern "system" fn Java_com_pyflix_app_data_MovieBoxBridge_nativeDetails(
    mut env: JNIEnv,
    _class: JClass,
    provider: JString,
    id: JString,
) -> jstring {
    let provider_s: String = env.get_string(&provider).map(|s| s.into()).unwrap_or_default();
    let id_s: String = env.get_string(&id).map(|s| s.into()).unwrap_or_default();
    let kind = parse_provider(&provider_s);

    let out = rt().block_on(async move {
        let svc = MovieBoxService::new();
        if matches!(kind, ProviderKind::MovieBox) {
            let _ = svc.init_moviebox().await;
        }
        match svc.details_typed(kind, &id_s).await {
            Ok(detail) => serde_json::json!({ "ok": true, "item": detail }).to_string(),
            Err(err) => serde_json::json!({ "ok": false, "error": err.to_string() }).to_string(),
        }
    });
    to_jstring(&mut env, out)
}

#[no_mangle]
pub extern "system" fn Java_com_pyflix_app_data_MovieBoxBridge_nativeEpisodeStreams(
    mut env: JNIEnv,
    _class: JClass,
    provider: JString,
    id: JString,
    season: jni::sys::jint,
    episode: jni::sys::jint,
) -> jstring {
    let provider_s: String = env.get_string(&provider).map(|s| s.into()).unwrap_or_default();
    let id_s: String = env.get_string(&id).map(|s| s.into()).unwrap_or_default();
    let kind = parse_provider(&provider_s);

    let out = rt().block_on(async move {
        let svc = MovieBoxService::new();
        if matches!(kind, ProviderKind::MovieBox) {
            let _ = svc.init_moviebox().await;
        }
        match svc
            .episode_streams(kind, &id_s, season.max(1) as usize, episode.max(1) as usize)
            .await
        {
            Ok(releases) => serde_json::json!({ "ok": true, "releases": releases }).to_string(),
            Err(err) => serde_json::json!({ "ok": false, "error": err.to_string() }).to_string(),
        }
    });
    to_jstring(&mut env, out)
}
