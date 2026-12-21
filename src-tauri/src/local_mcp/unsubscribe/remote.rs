use super::UnsubscribePlan;
use crate::domain::provider::FeedIdentifier;
use crate::infra::provider::traits::FeedProvider;
use crate::local_mcp::protocol::Failure;
use crate::service::sync::freshrss::GReaderSession;

pub(in crate::local_mcp) struct RemoteUnsubscribe {
    action: Option<(GReaderSession, String)>,
}

impl RemoteUnsubscribe {
    pub(in crate::local_mcp) fn will_send(&self) -> bool {
        self.action.is_some()
    }

    pub(in crate::local_mcp) async fn send(self) -> Result<(), Failure> {
        let Some((session, remote_id)) = self.action else {
            return Ok(());
        };
        session
            .provider()
            .delete_subscription(&FeedIdentifier::Remote { remote_id })
            .await
            .map_err(|_| Failure::Unavailable)
    }
}

pub(in crate::local_mcp) async fn prepare_remote_unsubscribe(
    plan: &UnsubscribePlan,
) -> Result<RemoteUnsubscribe, Failure> {
    if !plan.fresh_rss() {
        return Ok(RemoteUnsubscribe { action: None });
    }
    let session = GReaderSession::establish(plan.account())
        .await
        .map_err(|_| Failure::Unavailable)?;
    prepare_with_session(plan, session).await
}

async fn prepare_with_session(
    plan: &UnsubscribePlan,
    session: GReaderSession,
) -> Result<RemoteUnsubscribe, Failure> {
    if !plan.fresh_rss() {
        return Ok(RemoteUnsubscribe { action: None });
    }
    let provider = session.provider();
    let subscriptions = provider
        .get_subscriptions()
        .await
        .map_err(|_| Failure::Unavailable)?;
    let matches = subscriptions
        .iter()
        .filter(|subscription| match plan.remote_id() {
            Some(remote_id) => subscription.remote_id == remote_id,
            None => subscription.url == plan.url(),
        })
        .collect::<Vec<_>>();
    match matches.as_slice() {
        [] => Ok(RemoteUnsubscribe { action: None }),
        [subscription] if subscription.url == plan.url() && !subscription.remote_id.is_empty() => {
            Ok(RemoteUnsubscribe {
                action: Some((session, subscription.remote_id.clone())),
            })
        }
        _ => Err(Failure::PreviewChanged),
    }
}

#[cfg(test)]
pub(in crate::local_mcp) async fn unsubscribe_with_session(
    plan: &UnsubscribePlan,
    session: GReaderSession,
) -> Result<(), Failure> {
    prepare_with_session(plan, session).await?.send().await
}
