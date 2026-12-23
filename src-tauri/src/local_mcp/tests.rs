use std::io::ErrorKind;

use serde_json::json;
use tokio::io::{duplex, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use uuid::Uuid;

use super::protocol::{self, Credential, Failure, Operation, Page, Request, TIMEOUT};
use super::transport::{connect, Listener, MAX_CONNECTIONS};

fn request() -> Request {
    Request {
        account: None,
        operation: Operation::ListLabels,
        page: Page::default(),
        subscription_filter: None,
        client_id: Uuid::new_v4(),
    }
}

#[tokio::test]
async fn local_peer_requires_the_pairing_and_receives_only_authenticated_results() {
    let key = Credential::new();
    let mut listener = Listener::bind(key.endpoint).unwrap();
    let endpoint = key.endpoint;

    drop(connect(endpoint).await.unwrap());
    match tokio::time::timeout(TIMEOUT, listener.accept())
        .await
        .expect("the previous disconnect should not prevent accept")
    {
        Ok(mut disconnected) => {
            let result = tokio::time::timeout(TIMEOUT, protocol::receive(&mut disconnected, &key))
                .await
                .expect("the peer that disconnected should not leave a pending read");
            assert!(result.is_err());
            listener.recycle(disconnected);
        }
        Err(error) => assert_eq!(error.kind(), ErrorKind::ConnectionAborted),
    }

    let mut invalid = Credential::new();
    invalid.endpoint = endpoint;
    let (mut peer, mut wrong) = tokio::time::timeout(TIMEOUT, async {
        tokio::try_join!(biased; listener.accept(), connect(endpoint))
    })
    .await
    .expect("the wrong-key peer should reach the listening server after the previous disconnect")
    .expect("wrong-key peer should connect without sharing credentials");
    assert_pairing_declined(&mut wrong, &mut peer, &invalid, &key).await;
    listener.recycle(peer);
    drop(wrong);

    for _ in 0..=MAX_CONNECTIONS {
        assert_authenticated_round_trip(&mut listener, &key).await;
    }

    drop(listener);
    assert_listener_closed(&key).await;
}

pub(super) async fn assert_listener_closed(key: &Credential) {
    #[cfg(unix)]
    assert!(connect(key.endpoint).await.is_err());
    #[cfg(windows)]
    super::transport::assert_endpoint_closed(key, request()).await;
}

#[tokio::test]
async fn mismatched_pairing_is_rejected_while_both_handles_remain_open() {
    let (mut client, mut server) = duplex(512);
    let key = Credential::new();
    let mut invalid = Credential::new();
    invalid.endpoint = key.endpoint;
    assert_pairing_declined(&mut client, &mut server, &invalid, &key).await;
}

async fn assert_pairing_declined<C, S>(
    client: &mut C,
    server: &mut S,
    invalid: &Credential,
    key: &Credential,
) where
    C: AsyncRead + AsyncWrite + Unpin,
    S: AsyncRead + AsyncWrite + Unpin,
{
    let (rejected, wrong_result) = tokio::time::timeout(TIMEOUT, async {
        tokio::join!(
            protocol::receive(server, key),
            protocol::call(client, invalid, request()),
        )
    })
    .await
    .expect("both sides must reject the pairing while both handles are still open");
    assert_eq!(rejected.err().unwrap().kind(), ErrorKind::PermissionDenied);
    assert_eq!(
        wrong_result.unwrap_err().kind(),
        ErrorKind::PermissionDenied
    );
}

async fn assert_authenticated_round_trip(listener: &mut Listener, key: &Credential) {
    let (mut connection, mut peer) = tokio::time::timeout(TIMEOUT, async {
        tokio::try_join!(biased; listener.accept(), connect(key.endpoint))
    })
    .await
    .expect("the listener must accept a valid peer after a prior disconnect")
    .expect("the same listener must still allow a valid connection");
    let server = async {
        let (request, client, server) = protocol::receive(&mut connection, key)
            .await
            .expect("the credentials must authenticate the reconnecting peer");
        assert!(matches!(request.operation, Operation::ListLabels));
        protocol::reply(
            &mut connection,
            key,
            (client, server),
            Ok(json!({"labels": [], "next_cursor": null})),
        )
        .await
    };
    let client = protocol::call(&mut peer, key, request());
    let (acknowledged, result) =
        tokio::time::timeout(TIMEOUT, async { tokio::join!(server, client) })
            .await
            .expect("the request, reply and acknowledgement must complete after reconnecting");
    assert!(acknowledged.is_ok());
    assert_eq!(
        result.unwrap().unwrap(),
        json!({"labels": [], "next_cursor": null})
    );
    listener.recycle(connection);
}

#[tokio::test]
async fn excessive_messages_are_rejected_without_reading_their_payload() {
    let key = Credential::new();
    let (mut client, mut server) = duplex(128);
    let send = async {
        client.write_all(Uuid::new_v4().as_bytes()).await.unwrap();
        client.read_exact(&mut [0; 48]).await.unwrap();
        client.write_u8(0).await.unwrap();
        client.write_all(&[0; 32]).await.unwrap();
        client.write_u32(u32::MAX).await.unwrap();
    };
    let (_, result) = tokio::time::timeout(TIMEOUT, async {
        tokio::join!(send, protocol::receive(&mut server, &key))
    })
    .await
    .unwrap();
    assert_eq!(result.err().unwrap().kind(), ErrorKind::InvalidData);
}

#[cfg(unix)]
#[tokio::test]
async fn client_does_not_connect_through_non_private_socket_directory() {
    use std::fs;
    use std::os::unix::fs::PermissionsExt;

    let endpoint = Uuid::new_v4();
    let listener = Listener::bind(endpoint).unwrap();
    let path = std::env::temp_dir().join(format!("um-{}", endpoint.simple()));
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
    let result = connect(endpoint).await;
    assert_eq!(result.unwrap_err().kind(), ErrorKind::PermissionDenied);
    drop(listener);
}

#[tokio::test]
async fn mutual_proof_round_trips_the_request_and_result() {
    let key = Credential::new();
    let (mut client, mut server) = duplex(512);
    let serve = async {
        let (request, nonce, proof) = protocol::receive(&mut server, &key).await.unwrap();
        assert!(matches!(request.operation, Operation::ListLabels));
        protocol::reply(&mut server, &key, (nonce, proof), Ok(json!({"labels": []})))
            .await
            .unwrap();
    };
    let (_, reply) = tokio::time::timeout(TIMEOUT, async {
        tokio::join!(serve, protocol::call(&mut client, &key, request()))
    })
    .await
    .unwrap();
    assert_eq!(reply.unwrap().unwrap(), json!({"labels": []}));
}

#[tokio::test]
async fn authenticated_account_denial_remains_a_server_reply() {
    let key = Credential::new();
    let (mut client, mut server) = duplex(512);
    let serve = async {
        let (_, nonce, proof) = protocol::receive(&mut server, &key)
            .await
            .expect("the test client should authenticate");
        protocol::reply(
            &mut server,
            &key,
            (nonce, proof),
            Err(Failure::AccessDenied),
        )
        .await
    };
    let (sent, received) = tokio::time::timeout(TIMEOUT, async {
        tokio::join!(serve, protocol::call(&mut client, &key, request()))
    })
    .await
    .expect("the server reply should complete");
    assert!(sent.is_ok());
    assert!(matches!(received, Ok(Err(Failure::AccessDenied))));
}

#[tokio::test]
async fn move_apply_can_reply_after_the_authentication_deadline() {
    use super::write::{Control, Mode, MoveToFolder};
    use std::time::Duration;
    use tokio::time::{sleep_until, Instant};

    let key = Credential::new();
    let (mut client, mut server) = duplex(1024);
    let deadline = Instant::now() + Duration::from_millis(250);
    let mut request = request();
    request.operation = Operation::MoveSubscriptionToFolder(MoveToFolder {
        subscription_id: "a".repeat(64),
        folder_id: "b".repeat(64),
        change: Control {
            request_id: Uuid::new_v4(),
            mode: Mode::Apply,
            preview_id: Some(Uuid::new_v4()),
        },
    });
    let serve = async {
        let (request, nonce, proof) = protocol::receive(&mut server, &key).await.unwrap();
        assert!(request.operation.is_move_apply());
        sleep_until(deadline).await;
        protocol::reply(
            &mut server,
            &key,
            (nonce, proof),
            Ok(json!({"subscriptions_moved":1})),
        )
        .await
        .unwrap();
    };
    let (_, response) = tokio::join!(
        serve,
        protocol::call_until(&mut client, &key, request, deadline)
    );
    assert_eq!(response.unwrap().unwrap(), json!({"subscriptions_moved":1}));
}

#[tokio::test]
async fn bulk_move_apply_of_32_subscriptions_fits_frame_and_extends_deadline() {
    use super::write::{Control, Mode, MoveSubscriptionsToFolder};
    use std::time::Duration;
    use tokio::time::{sleep_until, Instant};

    let key = Credential::new();
    let (mut client, mut server) = duplex(4096);
    let deadline = Instant::now() + Duration::from_millis(250);
    let mut request = request();
    request.operation = Operation::MoveSubscriptionsToFolder(MoveSubscriptionsToFolder {
        subscription_ids: (0..32).map(|index| format!("{index:064x}")).collect(),
        folder_id: "b".repeat(64),
        change: Control {
            request_id: Uuid::new_v4(),
            mode: Mode::Apply,
            preview_id: Some(Uuid::new_v4()),
        },
    });
    assert_eq!(request.limit(), Ok(50));
    let serve = async {
        let (received, nonce, proof) = protocol::receive(&mut server, &key).await.unwrap();
        assert!(received.operation.is_move_apply());
        sleep_until(deadline).await;
        protocol::reply(
            &mut server,
            &key,
            (nonce, proof),
            Ok(json!({"subscriptions_moved": 32})),
        )
        .await
        .unwrap();
    };
    let (_, response) = tokio::join!(
        serve,
        protocol::call_until(&mut client, &key, request, deadline)
    );
    assert_eq!(
        response.unwrap().unwrap(),
        json!({"subscriptions_moved": 32})
    );
}
