use std::io::ErrorKind;

use serde_json::json;
use tokio::io::{duplex, AsyncReadExt, AsyncWriteExt};
use uuid::Uuid;

use super::protocol::{self, Credential, Operation, Page, Request, TIMEOUT};
use super::transport::{connect, Listener};

fn request() -> Request {
    Request {
        operation: Operation::ListLabels,
        page: Page::default(),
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
        .unwrap()
    {
        Ok(mut disconnected) => {
            let result = tokio::time::timeout(TIMEOUT, protocol::receive(&mut disconnected, &key))
                .await
                .unwrap();
            assert!(result.is_err());
        }
        Err(error) => assert_eq!(error.kind(), ErrorKind::ConnectionAborted),
    }

    let mut invalid = Credential::new();
    invalid.endpoint = endpoint;
    let wrong = tokio::spawn(async move {
        let mut connection = connect(endpoint).await.unwrap();
        protocol::call(&mut connection, &invalid, request()).await
    });
    let mut peer = tokio::time::timeout(TIMEOUT, listener.accept())
        .await
        .unwrap()
        .unwrap();
    let rejected = protocol::receive(&mut peer, &key).await;
    assert!(rejected.is_err());
    assert_eq!(
        wrong.await.unwrap().unwrap_err().kind(),
        ErrorKind::PermissionDenied
    );
    drop(peer);

    let mut peer = connect(endpoint).await.unwrap();
    let mut connection = tokio::time::timeout(TIMEOUT, listener.accept())
        .await
        .unwrap()
        .unwrap();
    let server = async {
        let (request, client, server) = protocol::receive(&mut connection, &key).await.unwrap();
        assert!(matches!(request.operation, Operation::ListLabels));
        protocol::reply(
            &mut connection,
            &key,
            (client, server),
            Ok(json!({"labels": [], "next_cursor": null})),
        )
        .await
        .unwrap();
    };
    let client = protocol::call(&mut peer, &key, request());
    let (_, result) = tokio::time::timeout(TIMEOUT, async { tokio::join!(server, client) })
        .await
        .unwrap();
    assert_eq!(
        result.unwrap().unwrap(),
        json!({"labels": [], "next_cursor": null})
    );
    drop(connection);
    drop(peer);
    drop(listener);
    let closed = connect(endpoint).await;
    assert!(closed.is_err());
}

#[tokio::test]
async fn excessive_messages_are_rejected_without_reading_their_payload() {
    let key = Credential::new();
    let (mut client, mut server) = duplex(128);
    let send = async {
        client.write_all(Uuid::new_v4().as_bytes()).await.unwrap();
        client.read_exact(&mut [0; 48]).await.unwrap();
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
